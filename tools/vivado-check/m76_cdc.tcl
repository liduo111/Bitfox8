# Apply to a single synthesized M76 instance with both clocks defined.
# Preserve hierarchy. Reject missing / duplicated synchronizers.
# See guides/m76.md before integrating this example into a board project.
namespace eval m76 {
    variable fifos {read_commands 4 write_commands 4 read_data 6 write_data 6 write_responses 4}

    proc collect {names} {
        variable fifos
        set groups [dict create]
        foreach cell $names {
            if {![regexp {(^|/)(read_commands|write_commands|read_data|write_data|write_responses)/.*(read|write)_(gray|meta|sync)_reg\[([0-9]+)\]$} $cell -> prefix fifo ptr stage bit]} {
                continue
            }
            set key [list $fifo $ptr $stage $bit]
            if {[dict exists $groups $key]} {error "Duplicate M76 CDC endpoint $cell"}
            dict set groups $key $cell
        }
        set buses [list]
        foreach {fifo bits} $fifos {
            foreach dir {write read} {
                set bus [dict create]
                foreach stage {gray meta sync} {
                    for {set i 0} {$i<$bits} {incr i} {
                        set k [list $fifo $dir $stage $i]
                        if {![dict exists $groups $k]} {error "Missing M76 CDC endpoint $k"}
                        dict lappend bus $stage [dict get $groups $k]
                    }
                }
                lappend buses $bus
            }
        }
        if {[dict size $groups]!=144} {error "Unexpected M76 CDC topology"}
        return $buses
    }

    proc constrain {sys ui} {
        if {[llength $sys]!=1 || [llength $ui]!=1 || $sys eq $ui} {error "Two distinct clocks required"}
        set limit [expr {min([get_property PERIOD $sys],[get_property PERIOD $ui])}]
        # Bound both directions including distributed-memory data paths.
        # A blanket asynchronous clock-group exception would override these.
        set_max_delay -datapath_only -from $sys -to $ui $limit
        set_max_delay -datapath_only -from $ui -to $sys $limit
        set pins [get_cells -hierarchical -regexp {.*(read|write)_(gray|meta|sync)_reg\[[0-9]+\]}]
        set buses [collect $pins]
        foreach bus $buses {
            set src [dict get $bus gray]
            set dest [dict get $bus meta]
            foreach cell [concat $dest [dict get $bus sync]] {
                if {![get_property ASYNC_REG $cell]} {error "Missing ASYNC_REG on $cell"}
            }
            set_bus_skew -from $src -to $dest $limit
        }
        puts "BITFOX_CDC buses=[llength $buses] pointer_bits=48 max_ns=$limit"
    }
}
