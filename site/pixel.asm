; Verification-only CPU boot program. The reset value of PTR is 0.
; Set PTR to 0x40003000, then write shader slot 0 a byte at a time.
; The fragment assembler encodes MOV A #00FF00 as 0x118007E0.
LDI $40
STA PTR3
LDI $30
STA PTR1
LDI $E0
STA DATA0
LDI $07
STA DATA1
LDI $80
STA DATA2
LDI $11
STA DATA3

; Commit one slot at 0x40003020. Check the active length.
LDI $20
STA PTR0
LDI 1
STA DATA0
LDA DATA0
CMPI 1
JNZ failed
STA $02
SHOW
HLT
failed:
LDI $FF
STA $02
SHOW
HLT
