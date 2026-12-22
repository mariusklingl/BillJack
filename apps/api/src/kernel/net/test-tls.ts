// TEST ONLY – a self-signed certificate and its key for a local TLS server in tests of the
// pinned fetch and the AI provider. Issued for the invented names `ai.billjack.example` and
// `gateway.billjack.example`; trusted only where a test passes it as `ca`. It protects nothing.
export const TEST_TLS_KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgmXuCpiy6KsCXZ7go
wR63HdJw6fsmgQ/obbuyQcW+sqGhRANCAASs9mp64gEWRUyhEt+cBRuETN1FM88x
XvXoVcGFqe29LFsE9QsgTkxDq4HgzOJ5X88RHII5niJ6rnsXRIMy/CMU
-----END PRIVATE KEY-----
`;

export const TEST_TLS_CERT = `-----BEGIN CERTIFICATE-----
MIIB0DCCAXWgAwIBAgIUL5BDktuh/5ufbVw4Zc7KRYRJAmQwCgYIKoZIzj0EAwIw
HjEcMBoGA1UEAwwTYWkuYmlsbGphY2suZXhhbXBsZTAgFw0yNjEyMjEyMzI3NTJa
GA8yMTI2MTEyNzIzMjc1MlowHjEcMBoGA1UEAwwTYWkuYmlsbGphY2suZXhhbXBs
ZTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABKz2anriARZFTKES35wFG4RM3UUz
zzFe9ehVwYWp7b0sWwT1CyBOTEOrgeDM4nlfzxEcgjmeInquexdEgzL8IxSjgY4w
gYswHQYDVR0OBBYEFLxI3q3FpTywsoZ9zi+jCSgwfDRcMB8GA1UdIwQYMBaAFLxI
3q3FpTywsoZ9zi+jCSgwfDRcMA8GA1UdEwEB/wQFMAMBAf8wOAYDVR0RBDEwL4IT
YWkuYmlsbGphY2suZXhhbXBsZYIYZ2F0ZXdheS5iaWxsamFjay5leGFtcGxlMAoG
CCqGSM49BAMCA0kAMEYCIQC4nPPrvYo/wiy/VMAiyhAmEz6uBjJgxlsqgMsMLbE5
bAIhANIhx/Wy9TS47jsPkN1xmJsWehS6RuyNN8TGriykJ1/y
-----END CERTIFICATE-----
`;
