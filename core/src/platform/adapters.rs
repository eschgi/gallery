//! Which of the network adapters Windows lists are virtual machines', VPNs' and tunnels', by what they call
//! themselves: plain text, so that the rules are tested on any system.

/// What adapters for virtual machines, VPNs and tunnels call themselves: a phone is never on their networks.
const VIRTUAL_ADAPTERS: &[&str] = &[
    "virtual",
    "hyper-v",
    "vmware",
    "virtualbox",
    "vpn",
    "tap-",
    "wireguard",
    "tailscale",
    "zerotier",
    "loopback",
    "bluetooth",
    "wan miniport",
    "npcap",
];

/// What Windows calls the PC's own adapter on a Hyper-V virtual switch, `vEthernet (…)`; the second is `… #2`.
const HYPER_V_HOST_ADAPTER: &str = "hyper-v virtual ethernet adapter";

/// Whether an adapter is a virtual machine's, a VPN's or a tunnel's, whose network a phone is never on.
///
/// The PC's own adapter on a Hyper-V switch is one, unless it has a gateway: the switch is then an external one, bound
/// to the Wi-Fi or Ethernet adapter, and carries the PC's connection to its router in place of that adapter, which
/// keeps no address of its own. The adapter on an internal switch, the Default Switch's or WSL's, has no gateway.
pub(super) fn is_virtual(description: &str, gateway: bool) -> bool {
    let description = description.to_lowercase();
    if gateway && description.starts_with(HYPER_V_HOST_ADAPTER) {
        return false;
    }
    VIRTUAL_ADAPTERS.iter().any(|word| description.contains(word))
}

#[cfg(test)]
mod tests {
    use super::is_virtual;

    #[test]
    fn keeps_the_adapter_of_a_hyper_v_switch_that_carries_the_connection() {
        // An external switch: the PC's address and its router are on `vEthernet (…)`.
        assert!(!is_virtual("Hyper-V Virtual Ethernet Adapter", true));
        assert!(!is_virtual("Hyper-V Virtual Ethernet Adapter #2", true));
        // An internal switch: the Default Switch, WSL's.
        assert!(is_virtual("Hyper-V Virtual Ethernet Adapter", false));
        assert!(is_virtual("Hyper-V Virtual Ethernet Adapter #3", false));
    }

    #[test]
    fn skips_virtual_machines_vpns_and_tunnels_with_a_gateway_too() {
        for description in [
            "VirtualBox Host-Only Ethernet Adapter",
            "VMware Virtual Ethernet Adapter for VMnet8",
            // A virtual machine's own adapter, inside it: its gateway is the host's.
            "Microsoft Hyper-V Network Adapter",
            "TAP-Windows Adapter V9",
            "WireGuard Tunnel",
            "Microsoft Wi-Fi Direct Virtual Adapter #2",
            "Bluetooth Device (Personal Area Network)",
            "WAN Miniport (IP)",
        ] {
            assert!(is_virtual(description, true), "{description}");
            assert!(is_virtual(description, false), "{description}");
        }
    }

    #[test]
    fn keeps_wifi_and_ethernet_adapters() {
        for description in [
            "Intel(R) Wi-Fi 6E AX211 160MHz",
            "Realtek PCIe GbE Family Controller",
            "Intel(R) Ethernet Connection I219-LM",
        ] {
            assert!(!is_virtual(description, true), "{description}");
            assert!(!is_virtual(description, false), "{description}");
        }
    }
}
