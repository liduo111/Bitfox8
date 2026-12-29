# Test source selection with plain Tcl, never vendor synthesis or a device.
set root [file dirname [file dirname [file normalize [info script]]]]
set base [file join $root tools vivado-check]
set probe [file join $base check.tcl]
set current [file join $root rtl bitfox8.v]
set wide [file join $root rtl bitfox32.v]
set legacy [file join $base bitfox8.v]

proc check_probe {script expected pattern args} {
    set rc [catch {exec [info nameofexecutable] $script {*}$args 2>@1} log opts]
    if {$rc == 0 || [lindex [dict get $opts -errorcode] 2] ne $expected ||
        [string first $pattern $log] < 0} {
        error "Unexpected probe result ($args) $log"
    }
    if {$expected == 4 && [string first "NOT RUN: Vivado Tcl is required" $log] < 0} {
        error "Expected an explicit Vivado unavailable diagnostic"
    }
}
check_probe $probe 4 "core=current source=$current" kv260
check_probe $probe 4 "core=current source=$current" pynq-z2 current
check_probe $probe 4 "core=legacy source=$legacy" kv260 legacy
check_probe $probe 4 "core=b32 source=$wide top=bitfox32" kv260 b32
check_probe $probe 4 "core=b32 source=$wide top=bitfox32" pynq-z2 B32
check_probe $probe 2 "Expected core" kv260 invalid
check_probe $probe 2 "Expected target" unknown
puts "PASS default 8-bit, B32 with arithmetic and ISA includes, legacy, both device selections and invalid inputs"

# Reproduce the original standalone distribution in an empty directory.
set scratch [file join $root generated probe-[pid]-[clock clicks]]
if {[file exists $scratch]} {error "Test path in use"}
set tools [file join $scratch tools]
set dir [file join $tools vivado-check]
set copy [file join $dir check.tcl]
set old [file join $dir bitfox8.v]
file mkdir $dir
try {
    file copy $probe $copy
    file copy $legacy $old
    check_probe $copy 4 "core=legacy source=$old" kv260 auto
    check_probe $copy 3 "Missing input" kv260 current
    check_probe $copy 3 "Missing input" kv260 b32
    file mkdir [file join $scratch rtl]
    check_probe $copy 3 "Missing input" kv260 auto
    set w [file join $scratch rtl bitfox32.v]
    set m [file join $scratch rtl b32_math.v]
    file copy $wide $w
    check_probe $copy 3 "Missing input: $m" kv260 b32
    file copy [file join $root rtl b32_math.v] $m
    check_probe $copy 3 "Missing input: [file join $scratch rtl b32_isa.vh]" kv260 b32
    file delete $w $m
    puts "PASS standalone fallback and missing-current diagnostics, no synthesis invoked"
} finally {
    file delete $copy $old $dir $tools [file join $scratch rtl] $scratch
}
