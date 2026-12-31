# Batch-only OOC probe. No part, clock period, pinout or DDR IP is assumed.
set base [file dirname [file normalize [info script]]]
set rtl [file normalize [file join $base .. .. rtl]]
source [file join $base m76_cdc.tcl]
lassign $argv profile part sys_ns ui_ns action
if {$action eq ""} {set action synth}
if {[llength $argv]<4 || [llength $argv]>5 || ![regexp {^[a-zA-Z0-9_.-]+$} $part] ||
    $action ni {check synth route}} {
    error "Use profile part sys_period_ns ddr_period_ns ?check|synth|route?"
}
foreach t [list $sys_ns $ui_ns] {
    if {![string is double -strict $t] || !($t>0 && $t<=100000)} {error "Invalid clock period"}
}
set async 0
set params [list]
set headers [list]
switch -- $profile {
    grid {
        set top bf_m76_grid
        set names {bf_m76_bank bf_m76_cache bf_m76_grid bf_m76_switch}
    }
    dma {
        set top bf_m76_dma
        set async 1
        set headers {bf_m76_pins.vh}
        set names {bf_m76_dma bf_m76_cdc bf_m76_channel bf_m76_walk bf_m76_queue bf_fifo4}
    }
    soc - soc-r32 - soc-legacy {
        set top bf_b32_soc
        set async [expr {$profile ne "soc-legacy"}]
        set lg [expr {$profile eq "soc-r32" ? 5 : 4}]
        set params [list M76=$async ASYNC_DDR=1 NPU_LG=$lg]
        set names {bf_b32_soc bitfox32 b32_math b32_program b32_sram bf_fabric bf_axil bf_dma
            bf_shader_regs bf_xmem bf_rt81 bf_xdma bf_axi128 bf_banks bf_line_ram bf_fifo4}
        set headers {bf_map.vh b32_isa.vh q8_isa.vh g7_isa.vh bf_m76_pins.vh}
        foreach f [lsort [glob -directory $rtl bf_g7*.v bf_n75*.v bf_m76*.v]] {
            lappend names [file rootname [file tail $f]]
        }
    }
    default {error "Unknown profile. Use grid, dma, soc, soc-r32 or soc-legacy"}
}
set files [list]
foreach n $names {lappend files [file join $rtl $n.v]}
set required $files
foreach n $headers {lappend required [file join $rtl $n]}
foreach f $required {
    if {![file isfile $f] || ![file readable $f]} {error "Missing RTL input $f"}
}
puts "BITFOX_M76 profile=$profile top=$top sources=[llength $files] parameters=$params async=$async"
if {$action eq "check"} {puts "Source check only"; return}
if {![llength [info commands synth_design]]} {error "Vivado required for $action"}
if {[llength [get_parts -quiet $part]]!=1} {error "Check installed device support for $part"}
set dir [file join $base runs m76-$profile-$part]
file mkdir $dir
create_project -in_memory -part $part
set_property include_dirs [list $rtl] [current_fileset]
read_verilog -sv $files
set options [list -top $top -part $part -mode out_of_context -flatten_hierarchy none -include_dirs [list $rtl]]
if {[llength $params]} {lappend options -generic $params}
synth_design {*}$options
create_clock -name m76_sys -period $sys_ns [get_ports clk]
if {$async} {
    create_clock -name m76_ui -period $ui_ns [get_ports ddr_clk]
    m76::constrain [get_clocks m76_sys] [get_clocks m76_ui]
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
puts "BITFOX_M76_DONE inspect=$dir"
