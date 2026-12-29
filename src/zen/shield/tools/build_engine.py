# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at http://mozilla.org/MPL/2.0/.

"""Builds the Shield engine (a native library) with Cargo."""

import os
import shutil
import subprocess

import buildconfig


def main(output, *inputs):
    # The real folder (the engine tree links here): Cargo reads its settings
    # from where it runs, and must not use the browser's vendored crates.
    crate = os.path.realpath(
        os.path.join(os.path.dirname(os.path.realpath(__file__)), "..", "engine")
    )
    target_dir = os.path.join(buildconfig.topobjdir, "core-shield-target")
    env = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith(("CARGO_", "RUST")) and k not in ("MAKEFLAGS", "MFLAGS")
    }
    env["CARGO_TARGET_DIR"] = target_dir
    cargo = buildconfig.substs.get("CARGO") or shutil.which("cargo")
    rustc = buildconfig.substs.get("RUSTC")
    if rustc:
        env["RUSTC"] = rustc
    target = buildconfig.substs.get("RUST_TARGET")
    cmd = [cargo, "build", "--release", "--locked", "--manifest-path", os.path.join(crate, "Cargo.toml")]
    if target:
        cmd += ["--target", target]
    subprocess.check_call(cmd, env=env, cwd=crate)
    name = "%score_shield_engine%s" % (
        buildconfig.substs["DLL_PREFIX"],
        buildconfig.substs["DLL_SUFFIX"],
    )
    built = os.path.join(target_dir, target or "", "release", name)
    with open(built, "rb") as f:
        output.write(f.read())
    return set(inputs)
