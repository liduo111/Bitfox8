# Vivado batch probe. No board, IP repository, network target or cable is required.
set base [file dirname [file normalize [info script]]]
set board [string tolower [lindex $argv 0]]
set targets [dict create kv260 xck26-sfvc784-2LV-c pynq-z2 xc7z020clg400-1]
if {![dict exists $targets $board]} {
    puts stderr "Expected target: kv260 or pynq-z2"
    exit 2
}
set part [dict get $targets $board]
# A full checkout must follow the real design. A standalone copy still
# contains the historical preflight core for the original tool package.
set core [string tolower [lindex $argv 1]]
set design [file normalize [file join $base .. .. rtl bitfox8.v]]
if {$core eq "" || $core eq "auto"} {
    set core [expr {[file isdirectory [file dirname $design]] ? "current" : "legacy"}]
}
switch -- $core {
    current {set rtl $design}
    legacy  {set rtl [file join $base bitfox8.v]}
    default {
        puts stderr "Expected core: auto, current or legacy"
        exit 2
    }
}
puts "BITFOX_INPUT core=$core source=$rtl"
if {![file readable $rtl]} {
    puts stderr "Missing input: $rtl"
    exit 3
}
proc run_probe {part rtl} {
    puts "Vivado [version -short] requested device $part"
    set matches [get_parts -quiet $part]
    if {[llength $matches] != 1} {
        error "Device $part unavailable. Check installed device support and license."
    }
    create_project -in_memory -part $part
    read_verilog $rtl
    synth_design -mode out_of_context -part $part -top bitfox8
    set count [llength [get_cells -hierarchical -filter {IS_PRIMITIVE == 1}]]
    if {$count == 0} {error "The synthesized netlist is empty."}
    report_utilization -file utilization.rpt
    write_checkpoint -force bitfox8_ooc.dcp
    foreach item {utilization.rpt bitfox8_ooc.dcp} {
        if {![file isfile $item] || [file size $item] == 0} {
            error "Missing or empty result: $item"
        }
    }
    puts "BITFOX_OOC_OK target=$part primitives=$count"
}
if {[llength [info commands synth_design]] == 0} {
    puts stderr "NOT RUN: Vivado Tcl is required. Board=$board part=$part"
    exit 4
}
if {[catch {run_probe $part $rtl} msg]} {
    puts stderr "BITFOX_OOC_FAILED $msg"
    exit 1
}
exit 0
