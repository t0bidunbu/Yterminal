use std::io::{Read, Write};
use std::thread;

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use tauri::ipc::{Channel, Response};

/// A single environment mutation to apply to the shell before it is spawned.
#[derive(Debug, PartialEq, Eq)]
enum EnvOp {
    Set(&'static str, &'static str),
    Remove(&'static str),
}

/// Decide the shell's environment hygiene, independent of any real process.
///
/// Kept pure (no `std::env` access, no spawn) so the session-restore rule —
/// which otherwise lets all fresh panes fight over one Apple zsh session file —
/// is unit-testable. `lang_present` is whether `LANG` is already set in the
/// parent environment.
fn session_env(restore_session: bool, lang_present: bool) -> Vec<EnvOp> {
    let mut ops = vec![
        EnvOp::Set("TERM", "xterm-256color"),
        EnvOp::Remove("TERM_PROGRAM_VERSION"),
    ];
    if restore_session {
        // Opt in to Apple's zsh session restore (/etc/zshrc_Apple_Terminal)
        // with a stable id so this pane resumes the same session each start.
        ops.push(EnvOp::Set("TERM_PROGRAM", "Apple_Terminal"));
        ops.push(EnvOp::Set("TERM_SESSION_ID", "yterminal-restore-pane"));
    } else {
        // Don't inherit another terminal's identity (e.g. when launched via
        // `open` from Terminal.app), or Apple's zsh session restore kicks in
        // and all panes fight over the same session file.
        ops.push(EnvOp::Set("TERM_PROGRAM", "yterminal"));
        ops.push(EnvOp::Remove("TERM_SESSION_ID"));
    }
    // Apps launched from Finder get no locale; a C-locale shell breaks UTF-8
    // prompt themes (e.g. "closing brace expected" from zsh).
    if !lang_present {
        ops.push(EnvOp::Set("LANG", "de_DE.UTF-8"));
    }
    ops
}

pub struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
}

impl Drop for PtySession {
    fn drop(&mut self) {
        let _ = self.child.kill();
    }
}

impl PtySession {
    pub fn spawn(
        shell: &str,
        cols: u16,
        rows: u16,
        on_output: Channel<Response>,
        restore_session: bool,
    ) -> Result<Self, String> {
        let pair = native_pty_system()
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())?;

        let mut cmd = CommandBuilder::new(shell);
        // Login shell so ~/.zprofile (Homebrew/MacPorts PATH etc.) is read,
        // matching Terminal.app's behaviour.
        #[cfg(not(windows))]
        cmd.arg("-l");
        // Env hygiene is decided by session_env() (pure, tested); apply it here.
        for op in session_env(restore_session, std::env::var("LANG").is_ok()) {
            match op {
                EnvOp::Set(key, val) => {
                    cmd.env(key, val);
                }
                EnvOp::Remove(key) => {
                    cmd.env_remove(key);
                }
            }
        }
        if let Some(home) = dirs_home() {
            cmd.cwd(home);
        }

        let child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
        // Drop the slave handle so the master sees EOF once the shell exits.
        drop(pair.slave);

        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;

        thread::spawn(move || {
            let mut buf = [0u8; 8192];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break, // shell exited
                    Ok(n) => {
                        // Raw body delivered to the frontend as an ArrayBuffer,
                        // no JSON number-array round trip.
                        if on_output.send(Response::new(buf[..n].to_vec())).is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
        });

        Ok(Self {
            master: pair.master,
            writer,
            child,
        })
    }

    pub fn write(&mut self, data: &[u8]) -> Result<(), String> {
        self.writer.write_all(data).map_err(|e| e.to_string())?;
        self.writer.flush().map_err(|e| e.to_string())
    }

    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), String> {
        self.master
            .resize(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())
    }
}

fn home_from(home: Option<String>, userprofile: Option<String>) -> Option<String> {
    home.or(userprofile)
}

fn dirs_home() -> Option<String> {
    home_from(
        std::env::var("HOME").ok(),
        std::env::var("USERPROFILE").ok(),
    )
}

fn shell_or_default(env_shell: Option<String>) -> String {
    env_shell.unwrap_or_else(|| "/bin/bash".into())
}

pub fn default_shell() -> String {
    #[cfg(windows)]
    {
        std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".into())
    }
    #[cfg(not(windows))]
    {
        shell_or_default(std::env::var("SHELL").ok())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // The PTY seam on the Rust side: the environment a shell is spawned with.
    // A bug here is expensive — fresh panes silently sharing one session file,
    // or a C-locale shell mangling UTF-8 prompts.

    #[test]
    fn restore_session_adopts_apple_identity() {
        let ops = session_env(true, true);
        assert!(ops.contains(&EnvOp::Set("TERM_PROGRAM", "Apple_Terminal")));
        assert!(ops.contains(&EnvOp::Set("TERM_SESSION_ID", "yterminal-restore-pane")));
    }

    #[test]
    fn fresh_session_disowns_apple_identity() {
        let ops = session_env(false, true);
        assert!(ops.contains(&EnvOp::Set("TERM_PROGRAM", "yterminal")));
        assert!(ops.contains(&EnvOp::Remove("TERM_SESSION_ID")));
        // Must NOT carry Apple's identity, or all fresh panes fight over one
        // zsh session-restore file.
        assert!(!ops.contains(&EnvOp::Set("TERM_PROGRAM", "Apple_Terminal")));
    }

    #[test]
    fn term_type_set_and_version_scrubbed_regardless_of_mode() {
        for restore in [true, false] {
            let ops = session_env(restore, false);
            assert!(ops.contains(&EnvOp::Set("TERM", "xterm-256color")));
            assert!(ops.contains(&EnvOp::Remove("TERM_PROGRAM_VERSION")));
        }
    }

    #[test]
    fn lang_defaulted_only_when_absent() {
        assert!(session_env(false, false).contains(&EnvOp::Set("LANG", "de_DE.UTF-8")));
        assert!(!session_env(false, true).contains(&EnvOp::Set("LANG", "de_DE.UTF-8")));
    }

    #[test]
    fn shell_falls_back_to_bash_when_unset() {
        assert_eq!(shell_or_default(None), "/bin/bash");
        assert_eq!(shell_or_default(Some("/bin/zsh".into())), "/bin/zsh");
    }

    #[test]
    fn home_prefers_home_over_userprofile() {
        assert_eq!(
            home_from(Some("/home/t".into()), Some("C:\\x".into())),
            Some("/home/t".into())
        );
        assert_eq!(home_from(None, Some("C:\\x".into())), Some("C:\\x".into()));
        assert_eq!(home_from(None, None), None);
    }
}
