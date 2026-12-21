# Third-party code in `shell/`

`kernel/` has its own notices (`kernel/THIRD-PARTY-NOTICES.md`). This file covers what the shell itself carries.

## `keo-qrcodegen.js` (shipped in the package)

The QR code encoder of Project Nayuki, taken from the npm package `nayuki-qr-code-generator` 1.8.0 (a TypeScript build of the original,
repackaged by Kirill Maltsev). It is used only to **draw** a QR code (`keo-qr.js`); nothing in keo reads one. The file is unchanged apart
from the wrapper around it and its last line (the module export became a global and a CommonJS export); the licence header of the original
is kept at its top.

    Copyright (c) Project Nayuki. (MIT License)
    https://www.nayuki.io/page/qr-code-generator-library

    MIT License

    Copyright (c) 2022 Kirill Maltsev

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.

## `jsqr` (development only, NOT in the package)

A QR code decoder (Apache-2.0), installed as a dev dependency so `tests/keo-qr-test.js` and `tests/keo-intro-test.js` can read back the codes
that keo draws and so prove they are readable. It is not copied into the package and nothing in keo calls it.

## `keo-yjs.js` (a built copy of Yjs, with lib0)

Yjs 13.6.31 (MIT licence, Kevin Jahns and others) and lib0 0.2.117, the small library it is built on (MIT licence, Kevin Jahns), bundled into
one plain script by `extension/vendor-yjs.js` with esbuild 0.28.1 (iife, minified, global `keoYjs`). The code is unchanged apart from being bundled;
the full licence text of both libraries is at the top of the file and must stay there. It is used to read and to put together the updates a shared
wiki page is made of (`keo-wikilog.js`, `keo-yupdate.js`). To refresh the copy, run `node extension/vendor-yjs.js --yjs <the yjs package folder>
--esbuild <the esbuild package folder>`; nothing in a package build needs either. The file is not listed in the package build yet: nothing in the
shell page loads it until the wiki pages' storage and exchange exist, and the tests load it straight from `shell/`.

## `keo-mlkem.js` (a built copy of the X-Wing key encapsulation, from the noble libraries)

The X-Wing scheme (ML-KEM-768 hybridised with X25519) from the npm package `@noble/post-quantum` 0.7.1, with the two libraries it is built on,
`@noble/curves` 2.4.0 and `@noble/hashes` 2.4.0 (all MIT licence, Paul Miller), bundled into one plain script by `extension/vendor-mlkem.js` with esbuild
0.24.2 (iife, minified, global `keoMlkem`, one member `xwing`). The code is theirs, unchanged apart from being bundled and cut down to what that one
export reaches; the full licence text of all three is at the top of the file and must stay there. It is used to encrypt mail to a person's published
key and to open mail sent to it (`keo-mailkey.js`). To refresh the copy, run `node extension/vendor-mlkem.js --pq <the @noble/post-quantum package folder>
--esbuild <the esbuild package folder>`; nothing in a package build needs either.

What is and is not known about it: the upstream README says the library has not been independently audited (a self-audit at 0.6.1 is the most it
claims), and it is plain JavaScript with no promise of constant-time execution. What was checked here, from a scratch folder outside this repository: its
ML-KEM-768 against the published test sets (Wycheproof, NIST ACVP, the C2SP CCTV negative keys), its X-Wing against the draft's vectors and against two
other implementations on the same inputs (see `dev.md`). `tests/keo-mailkey-test.js` repeats the X-Wing known answers on the built copy. The file is
not listed in the package build yet: nothing in the shell page loads it until mail exists.

## `keo-pqsig.js` (a built copy of the ML-DSA-44 signature scheme, from the noble libraries)

The ML-DSA-44 signature scheme (FIPS 204) from the npm package `@noble/post-quantum` 0.7.1, with the two libraries it is built on, `@noble/curves` 2.4.0 and
`@noble/hashes` 2.4.0 (all MIT licence, Paul Miller), bundled into one plain script by `extension/vendor-pqsig.js` with esbuild 0.24.2 (iife, minified, global
`keoPqsig`, one member `mldsa44`). The code is theirs, unchanged apart from being bundled and cut down to what that one export reaches; the full licence text of all
three is at the top of the file and must stay there. It is meant to make and check post-quantum signatures beside the classical ones (`keo-pq.js`). To refresh the
copy, run `node extension/vendor-pqsig.js --pq <the @noble/post-quantum package folder> --esbuild <the esbuild package folder>`; nothing in a package build needs either.

What is and is not known about it: the upstream README says the library has not been independently audited, and it is plain JavaScript with no promise of constant-time
execution. What was checked here: its ML-DSA-44 against the NIST ACVP known-answer vectors (key generation, signing with and without extra randomness, verification of
valid and altered signatures: `tests/keo-pq-test.js`, a committed subset by default and every ML-DSA-44 test of the published files with `--acvp`). No second
implementation of ML-DSA itself was run against it. The file is not listed in the package build yet: nothing in the shell page loads it.

## `keo-callclient.js` (a built copy of the call relay's browser client, with its media library)

The browser client of the keo call relay (keo-server, `sfu/client/keo-sfu-client.mjs`) together with the media library it uses, bundled into one plain script by
`extension/vendor-call.js` with esbuild 0.28.2 (iife, minified, global `keoRelayClient`). The libraries inside, each with the licence text kept at the top of the
file: mediasoup-client 3.27.0 (ISC), awaitqueue 3.3.1 (ISC), fake-mediastreamtrack 2.2.1 (ISC), h264-profile-level-id 2.3.3 (ISC), sdp-transform 3.0.0 (MIT),
debug 4.4.3 (MIT), ms 2.1.3 (MIT), events 3.3.0 (MIT) and @lukeed/uuid 2.0.1 (MIT). The relay client's own code is keo's. The page that loads it is the shell page,
never a world: a world is never handed this script, a stream or a key.

## `keo-callworker.js` (a built copy of the call's frame worker)

keo's own worker (keo-server, `sfu/client/keo-frame-worker.mjs` and `keo-frame-crypto.mjs`) that seals and opens the frames of a call, bundled into one plain script
by `extension/vendor-call.js`. It holds no other library.
