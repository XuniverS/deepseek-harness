# DeepSeek Harness

English | [中文](README.zh.md)

DeepSeek Harness (`dsh`) is an open-source agent harness developed by [DeepSeek AI](https://deepseek.com).

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Documentation: [https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

This fork adds side chats to the desktop app. Select a passage to ask about it in a new column, then select text in that chat to go one level deeper. The project graph links each conversation to its source. You can display two, three, or four columns.

## Download for Mac

[**Download DSH for Mac with Apple silicon (.dmg)**](https://github.com/XuniverS/deepseek-harness/releases/latest/download/DSH-mac-arm64.dmg)

Open the disk image, drag **DSH.app** to **Applications**, then open the installed app.

This build uses an ad hoc signature and has no Apple notarization. If macOS blocks the first launch because it cannot verify the developer, confirm that you downloaded DSH from this repository. If you trust the release, choose **System Settings → Privacy & Security → Open Anyway** for DSH. Keep Gatekeeper enabled. [Apple’s guide to opening downloaded apps](https://support.apple.com/102445)

**Optional download verification.** Save the checksum file alongside the DMG. Run the command below in that folder and confirm it reports `DSH-mac-arm64.dmg: OK`. [SHA-256 checksums](https://github.com/XuniverS/deepseek-harness/releases/latest/download/SHA256SUMS.txt)

```sh
shasum -a 256 -c SHA256SUMS.txt
```

To use your own model, open **Settings → Models → Add model provider**. Choose a third-party provider or enter a custom OpenAI-compatible endpoint and configure its credentials. [Model configuration guide](docs/user/guide/providers.md)

## Developer preview

DeepSeek Harness is in _developer preview_ and iterating rapidly. **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**

Review the [safety notice](SAFETY.md) before running the project.

## Run

### Run from `npm`

For the upstream DeepSeek AI release, install `Node.js` and run:

```sh
npx @deepseek-ai/dsh web
```

The command starts the Web UI at `http://127.0.0.1:3080` by default and opens it in the default browser for a local launch. An SSH launch only prints the host URL because the SSH client or editor owns the local forwarded address. Pass `--no-open` to run the server without opening a browser. See [Web UI guide](docs/user/guide/index.md).

### Run from source

To run this fork from a source checkout:

```sh
git clone https://github.com/XuniverS/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` prepares the repository artifacts. `pnpm dsh web` uses those built artifacts without rebuilding.

## Community and support

- Submit feedback or bug reports through [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions).
- Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your plugin repository for discoverability.
- Join <a href="https://discord.gg/4MrtZUhpxg">DeepSeek Harness Discord community</a>.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

Start with the [development guide](docs/development.md) and [architecture documentation](docs/architecture.md).

`pnpm run dev:web` builds, serves, and rebuilds client bundles on source edits in one terminal, and `make help` lists the matching Make targets for Web and Desktop; the guide's application commands section owns the full table.

For agents, follow [AGENTS.md](AGENTS.md).

## Citation

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
