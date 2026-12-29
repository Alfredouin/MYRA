#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.
"""Prints Firefox's install hash for an app folder: CityHash64 of the UTF-16
path of its Contents/MacOS folder (toolkit/mozapps/update/common/
commonupdatedir.cpp, other-licenses/nsis/Contrib/CityHash/cityhash/city.cpp).
Usage: install_hash.py /Applications/NAME.app"""
import struct, sys

M = (1 << 64) - 1
k0, k1, k2, k3 = 0xc3a5c85c97cb3127, 0xb492b66fbe98f273, 0x9ae16a3b2f90404f, 0xc949d7c7509e6557
def L64(s, i): return struct.unpack_from("<Q", s, i)[0]
def L32(s, i): return struct.unpack_from("<I", s, i)[0]
def rot(v, n): return v if n == 0 else ((v >> n) | (v << (64 - n))) & M
def rot1(v, n): return ((v >> n) | (v << (64 - n))) & M
def mix(v): return v ^ (v >> 47)
def h16(u, v):
    kMul = 0x9ddfea08eb382d69
    a = ((u ^ v) * kMul) & M; a ^= a >> 47
    b = ((v ^ a) * kMul) & M; b ^= b >> 47
    return (b * kMul) & M
def h0to16(s, n):
    if n > 8:
        a, b = L64(s, 0), L64(s, n - 8)
        return h16(a, rot1((b + n) & M, n)) ^ b
    if n >= 4:
        return h16((n + (L32(s, 0) << 3)) & M, L32(s, n - 4))
    if n > 0:
        y = s[0] + (s[n >> 1] << 8); z = n + (s[n - 1] << 2)
        return (mix(((y * k2) ^ (z * k3)) & M) * k2) & M
    return k2
def h17to32(s, n):
    a = (L64(s, 0) * k1) & M; b = L64(s, 8); c = (L64(s, n - 8) * k2) & M; d = (L64(s, n - 16) * k0) & M
    return h16((rot((a - b) & M, 43) + rot(c, 30) + d) & M, (a + rot(b ^ k3, 20) - c + n) & M)
def weak(w, x, y, z, a, b):
    a = (a + w) & M; b = rot((b + a + z) & M, 21); c = a
    a = (a + x + y) & M; b = (b + rot(a, 44)) & M
    return ((a + z) & M, (b + c) & M)
def weak_s(s, i, a, b): return weak(L64(s, i), L64(s, i + 8), L64(s, i + 16), L64(s, i + 24), a, b)
def h33to64(s, n):
    z = L64(s, 24); a = (L64(s, 0) + (n + L64(s, n - 16)) * k0) & M
    b = rot((a + z) & M, 52); c = rot(a, 37); a = (a + L64(s, 8)) & M; c = (c + rot(a, 7)) & M
    a = (a + L64(s, 16)) & M; vf = (a + z) & M; vs = (b + rot(a, 31) + c) & M
    a = (L64(s, 16) + L64(s, n - 32)) & M; z = L64(s, n - 8); b = rot((a + z) & M, 52); c = rot(a, 37)
    a = (a + L64(s, n - 24)) & M; c = (c + rot(a, 7)) & M; a = (a + L64(s, n - 16)) & M
    wf = (a + z) & M; ws = (b + rot(a, 31) + c) & M
    r = mix(((vf + ws) * k2 + (wf + vs) * k0) & M)
    return (mix((r * k0 + vs) & M) * k2) & M
def city64(s):
    n = len(s)
    if n <= 16: return h0to16(s, n)
    if n <= 32: return h17to32(s, n)
    if n <= 64: return h33to64(s, n)
    x = L64(s, 0); y = L64(s, n - 16) ^ k1; z = L64(s, n - 56) ^ k0
    v = weak_s(s, n - 64, n, y); w = weak_s(s, n - 32, (n * k1) & M, k0)
    z = (z + mix(v[1]) * k1) & M; x = (rot((z + x) & M, 39) * k1) & M; y = (rot(y, 33) * k1) & M
    n = (n - 1) & ~63; i = 0
    while True:
        x = (rot((x + y + v[0] + L64(s, i + 16)) & M, 37) * k1) & M
        y = (rot((y + v[1] + L64(s, i + 48)) & M, 42) * k1) & M
        x ^= w[1]; y ^= v[0]; z = rot(z ^ w[0], 33)
        v = weak_s(s, i, (v[1] * k1) & M, (x + w[0]) & M)
        w = weak_s(s, i + 32, (z + w[1]) & M, y)
        z, x = x, z; i += 64; n -= 64
        if n == 0: break
    return h16((h16(v[0], w[0]) + mix(y) * k1 + z) & M, (h16(v[1], w[1]) + x) & M)

if __name__ == "__main__":
    app = sys.argv[1].rstrip("/")
    print("%X" % city64((app + "/Contents/MacOS").encode("utf-16-le")))
