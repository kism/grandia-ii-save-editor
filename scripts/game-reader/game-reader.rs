// Where the player is in the running PC version, for the dev server's /maps (scripts/live-game.ts, which starts this
// inside the game's own Wine or Proton: nothing outside can read its memory on macOS). It only ever reads.
//
// Twenty times a second, a line of hex: X, Y and Z as floats (all zero bytes with no position, as in a battle), room, area,
// the 128 bytes of collected flags, as a save holds them, which way the camera looks (X, Y and Z of a length of 1), what the
// compass points to (below), and X, Y and Z of each enemy in the room. "! why" and it's over if something's wrong. Ends with the game, or when nobody reads
// its output.
//
// The addresses are from the function at 0x5FF850 of grandia2.exe that builds a save, copying each from where it lives.
// Not the room, which it takes from the last save: the one loaded is what 0x589E50, which changes room, compares with.
//
// No standard library and no import libraries, so it's a few KB and builds anywhere: build.sh
#![no_std]
#![no_main]
#![windows_subsystem = "console"]

use core::ffi::c_void;
use core::ptr::{addr_of, addr_of_mut, null_mut};

type Handle = *mut c_void;

#[link(name = "kernel32", kind = "raw-dylib")]
unsafe extern "system" {
    fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> Handle;
    fn Process32First(snapshot: Handle, entry: *mut Process) -> i32;
    fn Process32Next(snapshot: Handle, entry: *mut Process) -> i32;
    fn Module32First(snapshot: Handle, entry: *mut Module) -> i32;
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> Handle;
    fn ReadProcessMemory(process: Handle, at: usize, to: *mut u8, len: usize, read: *mut usize) -> i32;
    fn WaitForSingleObject(handle: Handle, ms: u32) -> u32;
    fn GetStdHandle(which: u32) -> Handle;
    fn WriteFile(file: Handle, from: *const u8, len: u32, written: *mut u32, overlapped: *mut c_void) -> i32;
    fn Sleep(ms: u32);
    fn ExitProcess(code: u32) -> !;
}

// PROCESSENTRY32 and MODULEENTRY32
#[repr(C)]
struct Process {
    size: u32,
    usage: u32,
    pid: u32,
    heap: usize,
    module: u32,
    threads: u32,
    parent: u32,
    priority: i32,
    flags: u32,
    exe: [u8; 260],
}
#[repr(C)]
struct Module {
    size: u32,
    id: u32,
    pid: u32,
    usage: [u32; 2],
    base: usize,
    base_size: u32,
    handle: Handle,
    name: [u8; 256],
    path: [u8; 260],
}

const SNAP_PROCESSES: u32 = 0x2;
const SNAP_MODULES: u32 = 0x8 | 0x10; // a 32-bit program's too
const INVALID: Handle = -1isize as Handle;
const READ_ONLY: u32 = 0x0010 | 0x0400 | 0x0010_0000; // VM_READ, QUERY_INFORMATION, SYNCHRONIZE
const STDOUT: u32 = -11i32 as u32;

// The build the addresses are of: the time in its PE header
const STAMP: u32 = 0x5640_FE82;
// All less the 0x400000 they're linked at
const COUNT: usize = 0x28_1D52; // u16: whether there's anyone to have a position
const PLAYER: usize = 0x28_1D54;
const ROOM: usize = 0x27_1C10;
const STATE: usize = 0x28_2264;
const CAMERA: usize = 0x28_1F80; // after where it is; what it looks at is at 0x681FB4

// What the compass can be set to, as 0x5D8DE0 lists it for the part of the room the player is in: how many places (u32),
// then the number of each in the map script's list, up to 8. Which of those it's set to is in STATE, and a flag for each,
// from the high bit, has it left out
const COMPASS: usize = 0x28_3A04;
const SET_TO: usize = 0x669;
const SCRIPT_FLAGS: usize = 0x28_3358;
const LEFT_OUT: usize = 0x860 / 8;

// The room's map script: how many people, enemies and things in it do something, and where the list of them is. Each has
// what it is at +8 and, at +0xC, what stands in the room, whose place is at +8
const ACTORS: usize = 0x230_9628;
const ACTOR: usize = 0xBC;
const ENEMY: u32 = 0x1003; // 0x1000 is an enemy, and the 3 goes once it's beaten
const MOST_ACTORS: usize = 128;
const MOST_ENEMIES: usize = 32;

const FLAGS: usize = 128;
const POINTS: usize = 14 + FLAGS + 12; // which it's set to, those left out, how many, the 8
const BYTES: usize = POINTS + 1 + 1 + 1 + 8;
const MOST: usize = BYTES + 12 * MOST_ENEMIES;
static mut PROCESS: Process = unsafe { core::mem::zeroed() };
static mut MODULE: Module = unsafe { core::mem::zeroed() };
static mut LIST: [u8; ACTOR * MOST_ACTORS] = [0; ACTOR * MOST_ACTORS];
static mut FOUND: [u8; MOST] = [0; MOST];
static mut LINE: [u8; MOST * 2 + 1] = [0; MOST * 2 + 1];

unsafe fn say(text: *const u8, len: usize) -> bool {
    let mut written = 0;
    unsafe { WriteFile(GetStdHandle(STDOUT), text, len as u32, &mut written, null_mut()) != 0 }
}
unsafe fn give_up(why: &[u8]) -> ! {
    unsafe {
        say(why.as_ptr(), why.len());
        ExitProcess(1)
    }
}

unsafe fn read(game: Handle, at: usize, to: *mut u8, len: usize) -> bool {
    let mut got = 0;
    unsafe { ReadProcessMemory(game, at, to, len, &mut got) != 0 && got == len }
}
unsafe fn word(game: Handle, at: usize) -> Option<usize> {
    let mut value = 0u32;
    unsafe { read(game, at, addr_of_mut!(value).cast(), 4) }.then_some(value as usize)
}

unsafe fn is_game(exe: *const u8) -> bool {
    b"grandia2.exe\0"
        .iter()
        .enumerate()
        .all(|(i, c)| unsafe { exe.add(i).read() }.to_ascii_lowercase() == *c)
}

unsafe fn find_game() -> Option<u32> {
    unsafe {
        let all = CreateToolhelp32Snapshot(SNAP_PROCESSES, 0);
        if all == INVALID {
            return None;
        }
        let entry = addr_of_mut!(PROCESS);
        (*entry).size = size_of::<Process>() as u32;
        let mut more = Process32First(all, entry);
        while more != 0 {
            if is_game(addr_of!((*entry).exe).cast()) {
                return Some((*entry).pid);
            }
            more = Process32Next(all, entry);
        }
        None
    }
}

// The player's position into the first 12 bytes
unsafe fn position(game: Handle, base: usize, to: *mut u8) -> Option<()> {
    unsafe {
        let count = word(game, base + COUNT)? as u16 as i16;
        if count <= 0 {
            return None;
        }
        let player = word(game, base + PLAYER).filter(|p| *p != 0)?;
        let body = word(game, player + 0x24).filter(|p| *p != 0)?;
        read(game, body + 8, to, 12).then_some(())
    }
}

// The compass's 11 bytes
unsafe fn compass(game: Handle, base: usize, state: usize, to: *mut u8) -> Option<()> {
    unsafe {
        let flags = word(game, base + SCRIPT_FLAGS).filter(|p| *p != 0)?;
        (read(game, state + SET_TO, to, 1)
            && read(game, flags + LEFT_OUT, to.add(1), 1)
            && read(game, base + COMPASS, to.add(2), 1)
            && read(game, base + COMPASS + 4, to.add(3), 8))
        .then_some(())
    }
}

// The enemies' positions, 12 bytes each, and how many there are
unsafe fn enemies(game: Handle, base: usize, to: *mut u8) -> Option<usize> {
    unsafe {
        let script = word(game, base + ACTORS).filter(|p| *p != 0)?;
        let count = word(game, script)?.min(MOST_ACTORS);
        let list: *mut u8 = addr_of_mut!(LIST).cast();
        if !read(game, word(game, script + 4)?, list, count * ACTOR) {
            return None;
        }
        let mut found = 0;
        for i in 0..count {
            let what = list.add(i * ACTOR + 8).cast::<u32>();
            let body = what.add(1).read_unaligned() as usize;
            if what.read_unaligned() & ENEMY == ENEMY
                && body != 0
                && found < MOST_ENEMIES
                && read(game, body + 8, to.add(found * 12), 12)
            {
                found += 1;
            }
        }
        Some(found)
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn start() -> ! {
    unsafe {
        let Some(pid) = find_game() else { give_up(b"! no grandia2.exe in this Wine session\n") };
        let game = OpenProcess(READ_ONLY, 0, pid);
        if game.is_null() {
            give_up(b"! can't open the game\n");
        }
        let modules = CreateToolhelp32Snapshot(SNAP_MODULES, pid);
        let module = addr_of_mut!(MODULE);
        (*module).size = size_of::<Module>() as u32;
        if modules == INVALID || Module32First(modules, module) == 0 {
            give_up(b"! can't find where the game is loaded\n");
        }
        let base = (*module).base;
        let stamp = word(game, base + 0x3C).and_then(|pe| word(game, base + pe + 8));
        if stamp.is_none() {
            give_up(b"! can't read the game's memory\n");
        }
        if stamp != Some(STAMP as usize) {
            give_up(b"! not the version of the game this knows\n");
        }
        let found: *mut u8 = addr_of_mut!(FOUND).cast();
        let line: *mut u8 = addr_of_mut!(LINE).cast();
        while WaitForSingleObject(game, 0) != 0 {
            if let Some(state) = word(game, base + STATE).filter(|p| *p != 0) {
                if position(game, base, found).is_none() {
                    for i in 0..12 {
                        found.add(i).write_volatile(0);
                    }
                }
                if read(game, base + ROOM, found.add(12), 2)
                    && read(game, state + 0x574, found.add(14), FLAGS)
                    && read(game, base + CAMERA, found.add(14 + FLAGS), 12)
                {
                    if compass(game, base, state, found.add(POINTS)).is_none() {
                        found.add(POINTS + 2).write(0);
                    }
                    let bytes = BYTES + 12 * enemies(game, base, found.add(BYTES)).unwrap_or(0);
                    for i in 0..bytes {
                        let byte = found.add(i).read();
                        for (j, n) in [byte >> 4, byte & 15].into_iter().enumerate() {
                            line.add(i * 2 + j).write(if n < 10 { b'0' + n } else { b'a' + n - 10 });
                        }
                    }
                    line.add(bytes * 2).write(b'\n');
                    if !say(line, bytes * 2 + 1) {
                        break;
                    }
                }
            }
            Sleep(50);
        }
        ExitProcess(0)
    }
}

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    unsafe { ExitProcess(2) }
}
