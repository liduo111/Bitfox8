# Bitfox Q8 out-of-context batch flow. Arguments are explicit so no
# arbitrary board or target frequency ends up in the public measurements.
set base [file dirname [file normalize [info script]]]
set rtl [file normalize [file join $base .. .. rtl]]
lassign $argv profile wide part sys_ns ui_ns action harts
if {[llength $argv]==6} {set harts [expr {$profile eq "core" ? 1 : 4}]}
if {[llength $argv] ni {6 7} || ![regexp {^[0-4]$} $wide] ||
    ![regexp {^[1-4]$} $harts] || $wide>$harts ||
    ![regexp {^[a-zA-Z0-9][a-zA-Z0-9_.-]*$} $part] ||
    $action ni {check synth route}} {
    error "Use profile P_count part sys_ns ddr_ns check|synth|route ?physical_count?"
}
foreach period [list $sys_ns $ui_ns] {
    if {![string is double -strict $period] || !($period>0 && $period<=100000)} {
        error "Expected positive clock periods"
    }
}
set names {bitfox32 b32_math bf_q8_vector}
set required {b32_isa.vh q8_isa.vh}
set async 0
set mask [expr {(1<<$wide)-1}]
if {$profile eq "core"} {
    if {$harts!=1} {error "A single core accepts 0 (E) or 1 (P)"}
    set top bitfox32
    set params [list Q8=1 BIG=$wide]
} else {
    lappend names b32_sram bf_line_ram bf_q8_sync bf_q8_program bf_q8_cluster
    lappend required bf_map.vh bf_q8_pins.vh sin.mem
    set params [list BIG_MASK=$mask HARTS=$harts]
    switch -- $profile {
        cluster {set top bf_q8_cluster}
        memory {
            set top bf_q8_lab
            lappend names bf_m76_grid bf_m76_bank bf_m76_cache bf_m76_switch bf_q8_lab
        }
        soc - soc-r32 - system {
            set top bf_q8_soc
            set async 1
            source [file join $base m76_cdc.tcl]
            lappend params ASYNC_DDR=1 NPU_LG=[expr {$profile eq "soc-r32" ? 5 : 4}]
            lappend required bf_m76_pins.vh g7_isa.vh
            if {$profile eq "system"} {lappend params SYSTEM=1}
            lappend names bf_xmem bf_rt81 bf_xdma bf_axi128 bf_banks bf_fifo4
            foreach f [lsort [glob -directory $rtl bf_g7*.v bf_n75*.v bf_m76*.v]] {
                lappend names [file rootname [file tail $f]]
            }
            lappend names bf_q8_soc
        }
        default {error "Profile must be core, cluster, memory, soc, soc-r32 or system"}
    }
}
set files [list]
foreach n $names {lappend files [file join $rtl $n.v]}
foreach f [concat $files $required] {
    set input [file join $rtl $f]
    if {![file isfile $input] || ![file readable $input]} {error "Missing input $input"}
}
puts "BITFOX_Q8 top=$top sources=[llength $files] parameters=$params async=$async"
if {$action eq "check"} {puts "Source check only"; return}
if {![llength [info commands synth_design]]} {error "Vivado required for $action"}
if {[llength [get_parts -quiet $part]]!=1} {error "Unknown part $part"}
set dir [file join $base runs q8-$profile-${harts}h-${wide}p-$part]
file mkdir $dir
create_project -in_memory -part $part
set_property include_dirs [list $rtl] [current_fileset]
if {$profile ne "core"} {add_files -norecurse [file join $rtl sin.mem]}
read_verilog -sv $files
set previous [pwd]
cd $rtl
synth_design -mode out_of_context -top $top -part $part -generic $params -flatten_hierarchy none -include_dirs [list $rtl]
cd $previous
create_clock -period $sys_ns -name q8_sys [get_ports clk]
if {$async} {
    create_clock -period $ui_ns -name q8_ui [get_ports ddr_clk]
    m76::constrain [get_clocks q8_sys] [get_clocks q8_ui]
}
if {$action eq "route"} {
    opt_design
    place_design
    route_design
    report_route_status -file [file join $dir route.rpt]
}
report_utilization -hierarchical -file [file join $dir $action-utilization.rpt]
report_timing_summary -report_unconstrained -file [file join $dir $action-timing.rpt]
if {$async} {
    report_cdc -details -file [file join $dir $action-cdc.rpt]
    report_bus_skew -file [file join $dir $action-skew.rpt]
    report_exceptions -coverage -file [file join $dir $action-exceptions.rpt]
}
write_checkpoint -force [file join $dir $action.dcp]
puts "BITFOX_Q8_DONE inspect=$dir"
