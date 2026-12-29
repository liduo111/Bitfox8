// Protocol test doubles for the native ports. These are *software*
// workers. They have no access to DUT memory or to the test's reference
// arrays. Their arithmetic is untimed and cannot predict hardware speed.
struct MatrixPeer {
    enum Phase { Claim, Rows, Weights, Emit, Finished };
    Phase phase=Claim;
    bool waiting=false;
    unsigned ticket=0,line=0,jobs=0,reads=0,writes=0,stalls=0;
    int rows[16*128],weights[128*128];

    uint32_t output(unsigned index) const {
        int sum=0;
        for(unsigned k=0;k<128;++k)
            sum+=rows[(index/128)*128+k]*weights[(index%128)*128+k];
        return static_cast<uint32_t>(sum);
    }
    void drive(Vbf_b32_soc& t,unsigned slot) const {
        if(waiting || phase==Finished)return;
        // Addresses are 32-bit word indices, four per 128-bit line.
        unsigned word_index=0,op=0;
        switch(phase){
            case Claim:
                op=2;word_index=98304/4;t.acc_din[slot*4]=1;
                break;
            case Rows: word_index=ticket*512+4*line;break;
            case Weights: word_index=4096+4*line;break;
            case Emit:
                op=1;word_index=8192+ticket*2048+4*line;
                for(unsigned k=0;k<4;k++)t.acc_din[slot*4+k]=output(line*4+k);
                break;
            default:return;
        }
        t.acc_op|=op<<(slot*2);
        t.acc_word|=word_index<<(slot*16);
        t.acc_valid|=1u<<slot;
    }
    void sample(const Vbf_b32_soc& t,unsigned slot,unsigned& claimed){
        const unsigned bit=1u<<slot;
        require(bool(t.acc_rvalid&bit)==waiting,"native reply not one cycle after read");
        if(waiting){
            waiting=false;
            if(phase==Claim){
                ticket=t.acc_dout[slot*4];
                require(ticket<8 && !(claimed&(1u<<ticket)),"duplicate native ticket");
                claimed|=1u<<ticket;
                phase=Rows;
                return;
            }
            require(phase==Rows || phase==Weights,"unrequested native data");
            int* buffer=phase==Rows ? rows : weights;
            for(unsigned k=0;k<16;k++){
                int v=(t.acc_dout[slot*4+k/4]>>(8*(k%4)))&255;
                buffer[16*line+k]=v<128 ? v : v-256;
            }
            reads++;
            if(++line==(phase==Rows ? 128u : 1024u)){
                line=0;
                phase=phase==Rows ? Weights : Emit;
            }
        }else if(t.acc_valid&bit){
            if(!(t.acc_ready&bit)){stalls++;return;}
            if(phase!=Emit){waiting=true;return;}
            writes++;
            if(++line==512){
                line=0;
                phase=++jobs==2 ? Finished : Claim;
            }
        }
    }
};
