# Changelog

All notable changes to WordSifter are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and version numbers follow [Semantic Versioning](https://semver.org/).

Versions 2.2.0 to 2.5.0 were numbered afterwards, from the project history. At the time they all said 2.1.0.

## [Unreleased]

## [2.7.0] - 2026-12-23

### Added

- AI setup links straight to the page where each paid service hands out keys.
- Free AI models on your own computer, through Ollama. AI setup lists the ones you have, marks the best one for lyrics that fits your graphics card, and says which one to get if there is a better choice.

### Changed

- AI options are off until an AI service is connected.
- Local models get almost five minutes to answer.

### Fixed

- Local models no longer spend time thinking before they answer.
- Cancel now stops a local model, so it does not keep the computer busy.

## [2.6.0] - 2026-12-23

### Added

- The version number is shown beside the WordSifter name, and opens this list of changes.
- AI on the shared web page, using each person's own key for OpenAI, Gemini, Claude or OpenRouter.
- Backup and Export on the shared web page.

### Fixed

- Cancel now stops a song analysis.
- A failed song analysis no longer leaves its loading window open.

## [2.5.0] - 2026-12-23

### Added

- A shared web version that runs in the browser and needs no server.

### Fixed

- Rhyme colors now load in browsers that lack a feature they relied on, such as Safari.

## [2.4.0] - 2026-12-23

### Added

- Words that rhyme share a color as you type.
- Pause on a word to see its syllables, rhymes, repeats and a few ideas. Pause on a bar's number to see each word's count.
- Notes and alternate lines beside their bars. Alternates are saved in the lyric vault.

### Changed

- Toolbar buttons that do not fit move into the More menu.

### Fixed

- A song could lose its vault file when a save failed just after its title changed.

## [2.3.0] - 2026-12-23

### Added

- Lyric vault: every song is saved as plain text in your user folder, with older wordings kept.
- Suno sync for your own lyrics, with a mark on bars you have already used.
- Numbered song versions that you can compare and restore.
- Live syllable counts, and word suggestions checked for length.
- Word memory: the AI can remember how you use a word, and you can edit it.

### Changed

- The AI now reads the whole song and its notes.

## [2.2.0] - 2026-12-23

### Added

- Song analysis with a rating.
- Paste a whole song, and find it again in the song library.
- Preview an AI change before using it.
- Windows desktop app.

### Security

- Stricter checks on requests to the local server and on backup files.

## [2.1.0] - 2026-08-24

### Added

- Tool wheel that can be moved, pinned and docked to a screen edge.
- Regenerate AI results and look back at earlier ones.
