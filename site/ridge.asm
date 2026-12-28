; 云脊竞速 / RIDGELINE   ROM 06   Bitfox 8
; $00:$01 路程 (低字节在前)   $02 车位 +128    $03 追近对手的进度
; $04 对手车位   $05 已超车数    $06 受击保护    $07 速度
; $08 横向速度 +128    $09 弯道 +128    $0A 增压储量    $0B 增压
; $0C 计时帧    $0D 车体    $0E 结算   $0F 秒    $10 目标速度
; $11 自动驾驶目标    $12 冲线倒数   $13 临时量
LDI 128
STA $02
STA $08
STA $09
STA $04
LDI 128
STA $03
LDI 48
STA $0A
LDI 3
STA $0D
LDI 6
STA $07
STA DRAW

frame:
LDA EVENT
ANDI 8
JZ drive
LDI 3
STA BANK

drive:
LDA $0C
ADDI 1
CMPI 30
JNC tick
LDA $0F
ADDI 1
STA $0F
CMPI 40
JNC next
LDA $12
JNZ next
LDI 2
STA $0E
JMP render
next:
LDI 0
tick:
STA $0C
LDA $06
JZ target
SUBI 1
STA $06

target:
LDI 0
STA $0B
LDI 6
STA $10
LDA $12
JNZ finish
LDA $06
CMPI 10
JC slow
LDA AUTO
JZ pedal
LDA $03
CMPI 130
JC boost
JMP speed
pedal:
LDA KEY
ANDI 8
JNZ slow
LDA KEY
ANDI 4
JZ speed
boost:
LDA $0A
JZ speed
SUBI 1
STA $0A
LDI 1
STA $0B
LDI 10
STA $10
JMP speed
slow:
LDI 3
STA $10
speed:
LDA $07
CMP $10
JZ roll
JC brake
ADDI 1
JMP roll
brake:
SUBI 1
roll:
STA $07
; 16 位里程，查正弦表生成连续的 S 弯。
LDA $00
ADD $07
STA $00
JNC curve
LDA $01
ADDI 1
STA $01
curve:
LDA $01
SHL
SHL
SHL
SHL
SHL
STA $13
LDA $00
SHR
SHR
SHR
ADD $13
ADDI 18
TAX
LDA SIN
STA $09
LDA $12
JNZ render

; 自动驾驶也必须逐帧打方向。人工接管后只读手柄。
LDA AUTO
JZ pilot
LDI 164
STA $11
LDA $04
CMPI 129
JNC follow
LDI 92
STA $11
follow:
LDA $02
SUB $11
ADDI 3
CMPI 7
JNC coast
CMPI 128
JNC left
JMP right
pilot:
LDA KEY
ANDI 1
JNZ left
LDA KEY
ANDI 2
JNZ right
coast:
LDA $08
CMPI 128
JZ turn
JC decrease
JMP increase
left:
LDA $08
CMPI 126
JNC turn
decrease:
SUBI 1
JMP turn
right:
LDA $08
CMPI 131
JC turn
increase:
ADDI 1
turn:
STA $08
LDA $02
ADD $08
SUBI 128
STA $02
; 弯道外推。刹车降速可消除侧滑。
LDA $07
CMPI 5
JNC barrier
LDA $09
CMPI 62
JNC drift_r
CMPI 194
JNC barrier
LDA $02
SUBI 1
STA $02
JMP barrier
drift_r:
LDA $02
ADDI 1
STA $02
barrier:
LDA $02
CMPI 74
JNC wall_l
CMPI 183
JNC chase
LDI 168
STA $02
LDI 125
JMP wall
wall_l:
LDI 88
STA $02
LDI 131
wall:
STA $08
LDA $06
JZ hit

; 相对速度决定前车的距离。在车身重叠区检测横向间距。
chase:
LDA $07
SUBI 3
ADD $03
STA $03
JC pass
CMPI 225
JNC render
LDA $02
SUB $04
ADDI 27
CMPI 55
JC render
LDI 72
STA $03
LDA $06
JNZ render
hit:
LDI 23
STA $06
LDI 3
STA $07
LDI 0
STA $0B
LDA $0D
SUBI 1
STA $0D
JNZ render
LDI 2
STA $0E
JMP render

pass:
LDA $05
ADDI 1
STA $05
CMPI 8
JZ flag
; 每次超车补充 24 格增压，最多 48。
LDA $0A
ADDI 24
CMPI 48
JNC tank
LDI 48
tank:
STA $0A
LDA $05
ANDI 3
JZ mid
CMPI 2
JZ lane_l
LDI 168
JMP spawn
mid:
LDI 128
JMP spawn
lane_l:
LDI 88
spawn:
STA $04
JMP render
flag:
LDI 36
STA $12
JMP render
finish:
LDA $12
SUBI 1
STA $12
JNZ speed
LDI 1
STA $0E
render:
SHOW
JMP frame
