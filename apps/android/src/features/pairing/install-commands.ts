// What the install page tells a person to run on the computer (PairingView.swift InstallPage); copied here, pasted there.

export type ComputerOS = 'mac' | 'linux'

export type InstallStep = { hint: string; command: string }

export const INSTALL_STEPS: Record<ComputerOS, { steps: InstallStep[]; note: string }> = {
  mac: {
    steps: [
      { hint: 'Install with Homebrew', command: 'brew install --cask leepokai/codync/codync' },
      { hint: 'or download the Mac app', command: 'https://github.com/leepokai/Codync/releases/latest/download/codync-macos.dmg' },
    ],
    note: 'Open Codync and it sets up the host on its own.',
  },
  linux: {
    steps: [
      { hint: 'Run the installer', command: 'curl -fsSL https://raw.githubusercontent.com/leepokai/Codync/main/packaging/install.sh | sh\ncodync-host install' },
      { hint: 'or install with Homebrew', command: 'brew install leepokai/codync/codync-host\ncodync-host install' },
    ],
    note: 'codync-host install keeps it running in the background.',
  },
}

export const ALL_OPTIONS: InstallStep = { hint: 'Every install option', command: 'https://www.codync.dev/#install' }

/** The scan page tells a Mac user to click a menu item, and a Linux user to run this. */
export const LINUX_PAIR_COMMAND = 'codync-host pair'
