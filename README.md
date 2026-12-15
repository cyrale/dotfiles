# dotfiles

Personal configuration managed with [chezmoi](https://www.chezmoi.io/).
Works on macOS (MacPorts) and Linux (Debian/Ubuntu, apt).

## What it sets up

- zsh (no oh-my-zsh) with fast startup, cached completions, aliases and history settings
- [Starship](https://starship.rs/) prompt, [zoxide](https://github.com/ajeetdsouza/zoxide), fzf
- zsh-autosuggestions and zsh-syntax-highlighting
- chezmoi configured to use `nano`
- Ghostty terminfo (Linux only)
- On development machines only: [mise](https://mise.jdx.dev/) and its tasks dependencies (`~/.config/mise/package.json`)

## Prerequisites

### Common

- `git` and `curl`
- `sudo` rights for the first installation (see [About sudo](#about-sudo))

### macOS

- [MacPorts](https://www.macports.org/install.php) installed (Xcode command line tools required: `xcode-select --install`)
- Optional: a Nerd Font (Caskaydia Cove or Fira Code) for the Starship prompt icons

### Linux (Debian/Ubuntu)

```sh
sudo apt update
sudo apt install -y git curl
```

`zsh` and the other tools are installed by the first `chezmoi apply`.

## Installation

```sh
sh -c "$(curl -fsLS get.chezmoi.io)" -- -b ~/.local/bin init --apply https://github.com/cyrale/dotfiles.git
```

chezmoi is installed in `~/.local/bin`. The repository is public, so no
credentials are needed. The `.zshrc` adds `~/.local/bin` to the `PATH`, so
`chezmoi` is available in every new shell once the dotfiles are applied.

During `init`, you will be asked:

| Question | Default | Meaning |
| --- | --- | --- |
| Development machine (mise, etc.) | `true` on macOS, `false` elsewhere | Installs and activates mise and the tasks dependencies |

The answer is stored in `~/.config/chezmoi/chezmoi.toml`. Edit this file
(or run `chezmoi init` again) to change it later.

## About sudo

The package installation script runs during the very first `chezmoi apply`
and needs root privileges (`apt install` on Linux, `port install` on macOS).

- **Before running the installation**, make sure your user can use `sudo`.
  The password will be asked once, in the middle of the process, so run the
  command in an interactive terminal (not through a non-interactive session).
- **On a server without sudo** (or without a password available), either:
  - run the installation as root once to install the packages, then run it
    again as your regular user, or
  - install the packages manually (see the list in the packages script in
    `.chezmoiscripts/`) and run the installation afterwards.
- After the first installation, `sudo` is no longer needed for day-to-day
  use: later `chezmoi apply` runs only reinstall packages if the packages
  list changes.

## After the installation

```sh
chsh -s "$(which zsh)"   # set zsh as the default shell (Linux, then log out/in)
exec zsh                  # reload the shell
```

Optional files, not versioned:

- `~/.zsh_secrets`: secrets and API keys, sourced by `.zshrc`
  (e.g. `export MAMMOUTH_API_KEY="xxx"`)

## Daily usage

```sh
chezmoi edit ~/.zshrc     # edit a managed file
chezmoi diff              # preview changes
chezmoi apply -v          # apply changes
chezmoi update            # pull the repository and apply
chezmoi cd                # go to the source directory
regen-completions         # regenerate cached completions, then: exec zsh
```

## Repository layout

```
.chezmoi.toml.tmpl        # init prompts and chezmoi config
.chezmoiignore            # per-OS / per-profile exclusions
.chezmoiscripts/          # install scripts (packages, mise, terminfo)
dot_zshrc.tmpl            # zsh configuration (macOS + Linux)
dot_config/mise/          # mise config and tasks
xterm-ghostty.terminfo    # Ghostty terminfo (installed on Linux)
```

## Troubleshooting

- **`chezmoi: command not found`** right after the installation: the
  `.zshrc` is not loaded yet. Run `exec zsh`, or use `~/.local/bin/chezmoi`
  directly.
- **Missing completions**: run `regen-completions`, then `exec zsh`.
- **`unknown terminal type xterm-ghostty` after `sudo -i`**: the terminfo is
  installed system-wide by the Linux script; run `chezmoi apply -v` again.
