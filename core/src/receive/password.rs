//! The password a phone gives before it may send, kept as a salted PBKDF2-HMAC-SHA256 hash and never in its words.
//! SHA-256 is the `sha2` crate's; HMAC and PBKDF2 are the few lines of RFC 2104 and RFC 8018 below, checked against
//! their published test vectors.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// PBKDF2 rounds, as OWASP advises for HMAC-SHA256: a phone gives the password once, so a guess costs the time a
/// phone waits.
pub(crate) const ITERATIONS: u32 = 600_000;

const BLOCK: usize = 64;

/// A password as Gallery keeps it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PasswordHash {
    /// Hex.
    pub salt: String,
    pub iterations: u32,
    /// Hex.
    pub hash: String,
    /// Counts the passwords set: a phone let in by an earlier one is asked again.
    pub version: u32,
}

impl PasswordHash {
    /// Hashes a new password with a random salt.
    pub(crate) fn new(password: &str, iterations: u32, version: u32) -> std::io::Result<PasswordHash> {
        let mut salt = [0u8; 16];
        getrandom::fill(&mut salt).map_err(std::io::Error::other)?;
        Ok(PasswordHash {
            salt: hex(&salt),
            iterations,
            hash: hex(&pbkdf2_sha256(password.as_bytes(), &salt, iterations)),
            version,
        })
    }

    /// Whether the password is this one, compared in constant time.
    pub(crate) fn verify(&self, password: &str) -> bool {
        let (Some(salt), Some(expected)) = (unhex(&self.salt), unhex(&self.hash)) else {
            return false;
        };
        let actual = pbkdf2_sha256(password.as_bytes(), &salt, self.iterations);
        expected.len() == actual.len() && expected.iter().zip(actual).fold(0u8, |diff, (a, b)| diff | (a ^ b)) == 0
    }
}

fn sha256(parts: &[&[u8]]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    for part in parts {
        hasher.update(part);
    }
    let mut out = [0u8; 32];
    out.copy_from_slice(&hasher.finalize());
    out
}

/// HMAC-SHA256 (RFC 2104).
fn hmac_sha256(key: &[u8], message: &[u8]) -> [u8; 32] {
    let mut block = [0u8; BLOCK];
    if key.len() > BLOCK {
        block[..32].copy_from_slice(&sha256(&[key]));
    } else {
        block[..key.len()].copy_from_slice(key);
    }
    let inner_pad: Vec<u8> = block.iter().map(|byte| byte ^ 0x36).collect();
    let outer_pad: Vec<u8> = block.iter().map(|byte| byte ^ 0x5c).collect();
    let inner = sha256(&[&inner_pad, message]);
    sha256(&[&outer_pad, &inner])
}

/// PBKDF2 with HMAC-SHA256 (RFC 8018), one block: 32 bytes.
fn pbkdf2_sha256(password: &[u8], salt: &[u8], iterations: u32) -> [u8; 32] {
    let mut first = salt.to_vec();
    first.extend_from_slice(&1u32.to_be_bytes());
    let mut u = hmac_sha256(password, &first);
    let mut result = u;
    for _ in 1..iterations {
        u = hmac_sha256(password, &u);
        for (out, byte) in result.iter_mut().zip(u) {
            *out ^= byte;
        }
    }
    result
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn unhex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|at| u8::from_str_radix(text.get(at..at + 2)?, 16).ok())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hmac_matches_rfc_4231() {
        assert_eq!(
            hex(&hmac_sha256(&[0x0b; 20], b"Hi There")),
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
        );
        // A key longer than a block is hashed first.
        assert_eq!(
            hex(&hmac_sha256(
                &[0xaa; 131],
                b"Test Using Larger Than Block-Size Key - Hash Key First"
            )),
            "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"
        );
    }

    #[test]
    fn pbkdf2_matches_the_published_vectors() {
        let vectors = [
            (1, "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"),
            (2, "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"),
            (4096, "c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a"),
        ];
        for (iterations, expected) in vectors {
            assert_eq!(hex(&pbkdf2_sha256(b"password", b"salt", iterations)), expected);
        }
    }

    #[test]
    fn verifies_only_the_password_it_was_made_from() {
        let hash = PasswordHash::new("girasole-27", 1000, 1).unwrap();
        assert!(hash.verify("girasole-27"));
        assert!(!hash.verify("girasole-28"));
        assert!(!hash.verify(""));
        let other = PasswordHash::new("girasole-27", 1000, 1).unwrap();
        assert_ne!(hash.salt, other.salt, "each password gets its own salt");
        let broken = PasswordHash {
            hash: "zz".into(),
            ..hash
        };
        assert!(!broken.verify("girasole-27"));
    }
}
