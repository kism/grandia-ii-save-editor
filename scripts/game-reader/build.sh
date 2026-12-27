#!/bin/sh
# Builds game-reader.exe, on any system. Needs rustup, and its Windows target once: rustup target add x86_64-pc-windows-msvc
# (On a Mac with Homebrew's rust too: brew install rustup, which this finds)
set -e
cd "$(dirname "$0")"
[ -d /opt/homebrew/opt/rustup/bin ] && PATH="/opt/homebrew/opt/rustup/bin:$PATH"
rustc --edition 2024 --target x86_64-pc-windows-msvc -C opt-level=s -C panic=abort -C linker=rust-lld \
  -C link-args='/entry:start /nodefaultlib /subsystem:console /brepro /debug:none' -o game-reader.exe game-reader.rs
ls -l game-reader.exe
