"""Topologically schedule the actual one-bit Yosys netlist for the browser."""
import json
from pathlib import Path

def compile_core():
    design = json.loads(Path("cpu.json").read_text(encoding="utf8"))["modules"]["bitfox8"]
    ports = {k: v["bits"] for k,v in design["ports"].items()}
    comb, flops, ready, schedule = {}, {}, set(["0","1"]), []
    for cell in design["cells"].values():
        kind=cell["type"][2:-1]
        con={k: v[0] for k,v in cell["connections"].items()}
        if kind=="DFF_P":
            assert con["C"]==ports["clk"][0]
            flops[con["Q"]]=con["D"]
        else:
            assert kind in ["AND","OR","XOR","NOT","MUX"]
            comb[con.pop("Y")]=(kind,con)
    ready.update(flops)
    js=["function BFCore(){","const w=new Uint8Array(%d);"% (max(list(comb)+list(flops))+1),
        "this.w=w;this.ticks=0;","this.clock=function(insn,read,reset=0){"]
    def wr(b):
        return str(b) if isinstance(b,str) else f"w[{b}]"
    def put(port,name):
        for i,bit in enumerate(ports[port]):
            js.append(f"w[{bit}]=({name}>>{i})&1;")
            ready.add(bit)
    def val(port):
        return "("+"|".join(f"({wr(b)}<<{i})" for i,b in enumerate(ports[port]))+")"
    def emit(bit):
        if bit in ready: return
        kind,con=comb[bit]
        for b in con.values(): emit(b)
        a=wr(con["A"]); b=wr(con.get("B","0")); s=wr(con.get("S","0"))
        op=dict(AND=f"{a}&{b}",OR=f"{a}|{b}",XOR=f"{a}^{b}",NOT=f"1^{a}",MUX=f"{s}?{b}:{a}")[kind]
        js.append(f"w[{bit}]={op};")
        ready.add(bit)
        schedule.append([bit,kind,con])
    put("insn","insn"); put("reset","reset")
    for bit in ports["addr"]: emit(bit)
    js.append(f"const addr=this.addr={val('addr')},din=read(addr);this.din=din;")
    put("din","din")
    for b in flops.values(): emit(b)
    for p in ["dout","we","show","halt"]:
        for b in ports[p]: emit(b)
        js.append(f"this.{p}={val(p)};")
    assert len(schedule)==len(comb)
    assert not set(flops).intersection(flops.values())
    for q,d in flops.items(): js.append(f"w[{q}]={wr(d)};")
    for p in ["pc","a","x","z","c"]: js.append(f"this.{p}={val(p)};")
    js += ["if(!reset)this.ticks++;","};","this.clock(0,()=>0,1);","}",
           "const gates="+json.dumps(schedule,separators=(',',':'))+";"]
    return "\n".join(js)

if __name__=="__main__":
    Path("core.js").write_text(compile_core(),encoding="utf8")
