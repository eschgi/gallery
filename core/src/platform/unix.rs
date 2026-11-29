//! Linux and macOS: the PC's network addresses and what receiving needs of the file system.

use std::ffi::{CStr, CString};
use std::io;
use std::net::Ipv4Addr;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::MetadataExt;
use std::path::Path;

use crate::model::NetworkKind;

/// Interfaces of containers, virtual machines, VPNs and tunnels: a phone is never on their networks.
const VIRTUAL_INTERFACES: &[&str] = &[
    "docker",
    "br-",
    "veth",
    "virbr",
    "vmnet",
    "vboxnet",
    "tun",
    "tap",
    "wg",
    "tailscale",
    "zt",
    "utun",
    "awdl",
    "llw",
    "bridge",
    "lxc",
    "cni",
    "flannel",
];

/// The PC's IPv4 addresses on the interfaces that are up, without loopback and virtual ones.
pub fn local_addresses() -> Vec<super::LocalAddress> {
    let gateways = default_route_interfaces();
    let mut addresses = Vec::new();
    let mut list: *mut libc::ifaddrs = std::ptr::null_mut();
    // SAFETY: getifaddrs fills a list that freeifaddrs frees; it is read only in between.
    unsafe {
        if libc::getifaddrs(&mut list) != 0 {
            return addresses;
        }
        let mut current = list;
        while !current.is_null() {
            let entry = &*current;
            current = entry.ifa_next;
            if entry.ifa_addr.is_null() || i32::from((*entry.ifa_addr).sa_family) != libc::AF_INET {
                continue;
            }
            let flags = entry.ifa_flags;
            if flags & (libc::IFF_UP as u32) == 0 || flags & (libc::IFF_LOOPBACK as u32) != 0 {
                continue;
            }
            let name = CStr::from_ptr(entry.ifa_name).to_string_lossy().into_owned();
            if VIRTUAL_INTERFACES.iter().any(|prefix| name.starts_with(prefix)) {
                continue;
            }
            let inet = &*entry.ifa_addr.cast::<libc::sockaddr_in>();
            let address = Ipv4Addr::from(u32::from_be(inet.sin_addr.s_addr));
            let kind = if name.starts_with("wl") {
                NetworkKind::Wifi
            } else if name.starts_with("en") || name.starts_with("eth") {
                NetworkKind::Ethernet
            } else {
                NetworkKind::Other
            };
            addresses.push(super::LocalAddress {
                address,
                gateway: gateways.contains(&name),
                interface: name,
                network: None,
                kind,
                public: None,
            });
        }
        libc::freeifaddrs(list);
    }
    addresses
}

/// The interfaces Linux's default routes leave through (`/proc/net/route`); none elsewhere.
fn default_route_interfaces() -> Vec<String> {
    let Ok(table) = std::fs::read_to_string("/proc/net/route") else {
        return Vec::new();
    };
    table
        .lines()
        .skip(1)
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let interface = fields.next()?;
            (fields.next()? == "00000000").then(|| interface.to_string())
        })
        .collect()
}

fn c_path(path: &Path) -> io::Result<CString> {
    CString::new(path.as_os_str().as_bytes()).map_err(io::Error::other)
}

/// The bytes this user may still write on the file system that holds `path`.
pub fn free_space(path: &Path) -> io::Result<u64> {
    let path = c_path(path)?;
    // SAFETY: a NUL-terminated path and a statvfs the call fills.
    unsafe {
        let mut stat: libc::statvfs = std::mem::zeroed();
        if libc::statvfs(path.as_ptr(), &mut stat) != 0 {
            return Err(io::Error::last_os_error());
        }
        #[allow(clippy::unnecessary_cast)]
        Ok(stat.f_bavail as u64 * stat.f_frsize as u64)
    }
}

/// The largest file the file system holds: 4 GiB less a byte on FAT (`vfat`); `None` when there is no such limit.
pub fn max_file_size(path: &Path) -> Option<u64> {
    #[cfg(target_os = "linux")]
    {
        const MSDOS_SUPER_MAGIC: i64 = 0x4d44;
        let path = c_path(path).ok()?;
        // SAFETY: a NUL-terminated path and a statfs the call fills.
        unsafe {
            let mut stat: libc::statfs = std::mem::zeroed();
            if libc::statfs(path.as_ptr(), &mut stat) != 0 {
                return None;
            }
            #[allow(clippy::unnecessary_cast)]
            (stat.f_type as i64 == MSDOS_SUPER_MAGIC).then_some(u64::from(u32::MAX))
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = path;
        None
    }
}

/// Whether two existing paths are on the same file system, so that a rename moves a file between them.
pub fn same_volume(a: &Path, b: &Path) -> bool {
    match (std::fs::metadata(a), std::fs::metadata(b)) {
        (Ok(a), Ok(b)) => a.dev() == b.dev(),
        _ => false,
    }
}

/// Renames a file, failing with `AlreadyExists` rather than replacing one: a hard link that fails when the name is
/// taken, then the old name goes. A file system without hard links (FAT) renames after a look.
pub fn rename_no_replace(from: &Path, to: &Path) -> io::Result<()> {
    match std::fs::hard_link(from, to) {
        Ok(()) => std::fs::remove_file(from),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Err(error),
        Err(error) if error.kind() == io::ErrorKind::CrossesDevices => Err(error),
        Err(_) => {
            if std::fs::symlink_metadata(to).is_ok() {
                return Err(io::Error::from(io::ErrorKind::AlreadyExists));
            }
            std::fs::rename(from, to)
        }
    }
}

/// The computer's name, as its network knows it.
pub fn computer_name() -> String {
    let mut buffer = [0u8; 256];
    // SAFETY: a buffer of the length given; gethostname NUL-terminates what fits.
    let result = unsafe { libc::gethostname(buffer.as_mut_ptr().cast(), buffer.len()) };
    if result != 0 {
        return String::new();
    }
    let end = buffer.iter().position(|&byte| byte == 0).unwrap_or(buffer.len());
    String::from_utf8_lossy(&buffer[..end]).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renames_without_replacing() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b, c) = (dir.path().join("a"), dir.path().join("b"), dir.path().join("c"));
        std::fs::write(&a, b"a").unwrap();
        std::fs::write(&b, b"b").unwrap();
        let error = rename_no_replace(&a, &b).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read(&b).unwrap(), b"b");
        rename_no_replace(&a, &c).unwrap();
        assert!(!a.exists());
        assert_eq!(std::fs::read(&c).unwrap(), b"a");
    }

    #[test]
    fn knows_free_space_and_the_volume() {
        let dir = tempfile::tempdir().unwrap();
        assert!(free_space(dir.path()).unwrap() > 0);
        assert!(same_volume(dir.path(), &dir.path().join(".")));
        assert!(!computer_name().is_empty());
    }
}
