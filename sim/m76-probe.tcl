# Run with tclsh, without a device database. Exercise selection and the
# post-synthesis endpoint checker separately. Never report Vivado QoR.
set home [file normalize [file join [file dirname [info script]] .. tools vivado-check]]
set script [file join $home m76.tcl]
proc check_source {name expected} {
    global script
    set log [exec [info nameofexecutable] $script $name test-part 8 4 check]
    if {[string first $expected $log]<0 || [string first "Source check only" $log]<0} {error $log}
}
check_source grid "top=bf_m76_grid sources=4"
check_source dma "top=bf_m76_dma sources=6"
check_source soc "M76=1 ASYNC_DDR=1 NPU_LG=4 async=1"
check_source soc-r32 "M76=1 ASYNC_DDR=1 NPU_LG=5 async=1"
check_source soc-legacy "M76=0 ASYNC_DDR=1 NPU_LG=4 async=0"
foreach args {{bad part 8 4} {grid part 8 0} {dma part -1 10} {soc part 8 4 hardware}} {
    if {![catch {exec [info nameofexecutable] $script {*}$args}]} {error "Bad arguments accepted"}
}
source [file join $home m76_cdc.tcl]
set cells [list]
foreach {fifo bits} {write_commands 4 read_commands 4 write_data 6 read_data 6 write_responses 4} {
    foreach d {write read} {
        foreach stage {gray meta sync} {
            for {set b 0} {$b<$bits} {incr b} {
                lappend cells [format {dut/ddr/%s/crossing.%s_%s_reg[%d]} $fifo $d $stage $b]
            }
        }
    }
}
set buses [m76::collect $cells]
if {[llength $buses]!=10} {error "Ten pointer buses expected"}
foreach broken [list [lrange $cells 1 end] [linsert $cells 0 [lindex $cells 9]]] {
    if {![catch {m76::collect $broken}]} {error "Missed a bad CDC endpoint list"}
}
puts "PASS M76 source selection, argument errors and synthetic CDC endpoint coverage"
