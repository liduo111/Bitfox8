# Exercise the actual Vivado file / generic lists with a second parser.
# This checks elaboration, never timing or placement.
set home [file normalize [file join [file dirname [info script]] .. tools vivado-check]]
set script [file join $home q8.tcl]
proc probe {kind p expect {physical 4}} {
    global script
    set argv [list $kind $p test-part 8 4 check]
    if {$physical!=4} {lappend argv $physical}
    source $script
    if {$top ne $expect || [llength $files] != [llength [lsort -unique $files]]} {
        error "Wrong files for $kind"
    }
    if {$kind eq "core"} {
        set want [list Q8=1 BIG=$p]
    } else {
        set want [list BIG_MASK=[expr {(1<<$p)-1}] HARTS=$physical]
    }
    if {$kind in {soc soc-r32 system}} {
        lappend want ASYNC_DDR=1 NPU_LG=[expr {$kind eq "soc-r32" ? 5 : 4}]
        if {$kind eq "system"} {lappend want SYSTEM=1}
        if {!$async} {error "no DDR constraints"}
    } elseif {$async} {error "unexpected DDR"}
    if {$params ne $want} {error "Wrong parameters for $kind"}
    set args [list -g2012 -tnull -s $top -I $rtl]
    foreach setting $params {lappend args -P${top}.$setting}
    exec iverilog {*}$args {*}$files 2>@1
}
foreach p {0 1} {probe core $p bitfox32}
foreach p {0 1 2 3 4} {
    probe cluster $p bf_q8_cluster
    probe memory $p bf_q8_lab
}
foreach p {1 2 3} {probe memory $p bf_q8_lab $p}
probe cluster 0 bf_q8_cluster 1
probe soc 1 bf_q8_soc 2
probe soc 4 bf_q8_soc
probe soc-r32 2 bf_q8_soc
probe system 4 bf_q8_soc
foreach params {{core 2 part 8 4 check} {cluster 5 part 8 4 check}
                {foo 1 part 8 4 check} {soc -2 part 8 4 check}
                {memory 4 part 0 4 check} {soc 3 bad/part 8 4 check}
                {soc 2 part 8 Inf check} {soc 2 part 8 4 build}
                {soc 3 part 8 4 check 2} {memory 0 part 8 4 check 0}
                {core 1 part 8 4 check 2} {memory 2 part 8 4 check 5}} {
    if {![catch {exec [info nameofexecutable] $script {*}$params}]} {
        error "Bad arguments accepted"
    }
}
puts "PASS Q8 batch manifests including 20 Icarus elaborations and 12 invalid inputs"
