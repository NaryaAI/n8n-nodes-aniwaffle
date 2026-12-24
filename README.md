# @aniwaffle/n8n-nodes-aniwaffle

This is an n8n community node. It lets you generate character speech with [Aniwaffle](https://aniwaffle.com) in your n8n workflows. Aniwaffle is a text-to-speech service with anime-style voices.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/n8n-community-license/) workflow automation platform.

[Installation](#installation) · [Operations](#operations) · [Credentials](#credentials) · [Usage](#usage) · [Troubleshooting](#troubleshooting) · [What leaves n8n](#what-leaves-n8n) · [Compatibility](#compatibility) · [Resources](#resources)

## Installation

**Verified by n8n:** once n8n has verified the node, search for "Aniwaffle" in the nodes panel and select **Install**. This works on n8n Cloud and on self-hosted instances that allow verified community nodes. Only an owner or admin of the instance can do it.

**Self-hosted, before the node is verified:** n8n blocks unverified packages by default. Start n8n with the environment variable `N8N_UNVERIFIED_PACKAGES_ENABLED=true`. Then:

1. Go to **Settings** > **Community nodes** and select **Install a community node**.
2. Enter `@aniwaffle/n8n-nodes-aniwaffle`.
3. Accept the notice about unverified code and select **Install**.

More in n8n's [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/).

## Operations

**Generate Speech** turns the text of each input item into one audio file.

| Field | What it does |
| --- | --- |
| **Text** | The words to speak. Up to 500 characters on the Free plan. On paid plans, keep each item to about 2,000, because a request that takes longer than about two minutes is cut off. The node refuses more than 20,000. |
| **Voice** | Choose a character from the list, or enter a voice ID. The default is Kohana. Voices of your own workspace come after the built-in ones. |
| **Model** | Choose a model from the list, or enter an ID that starts with `waffle:`. The default is Waffle Mono Flash. Your plan decides which models you can use. |
| **Options > File Name** | The name of the file, without the extension. The default is `speech`. |
| **Options > Output Format** | MP3 (default) or WAV. |
| **Options > Put Output File in Field** | The binary field that holds the file. The default is `data`. |

Kohana, Miharu and Shiho are cleared for commercial use. Voices marked **(non-commercial)** are not. See [Voices](https://aniwaffle.com/docs/voices).

**Text**, **Voice** (By ID), **Model** (By ID) and the options accept expressions, so each item can have its own.

If you ask for MP3, the file can still arrive as WAV. Use `fileName` or the type of the binary file instead of assuming `.mp3`.

A successful item has the audio as a binary file, and `text`, `voice`, `model`, `fileName`, `durationMs` and `requestId` as JSON. `text` is the text that was sent.

### How the text is prepared

If the text starts with an AI's thinking (`<think>` or `<thinking>`), that block is left out; without its closing tag, the whole text is, and if only the closing tag is there, everything before it is. Links and images in Markdown keep only their words. [Waffle tags](https://aniwaffle.com/docs/emotion-tags) and your own escapes (`\[`, `\<`, `\\`) stay, and every other `[`, `<` and `\` is escaped so that it is spoken. Nothing else is changed.

## Credentials

You need an Aniwaffle account and an API key.

1. Create a key in [Aniwaffle Studio](https://aniwaffle.com/app/keys).
2. In the **Aniwaffle** node, select **Connect to Aniwaffle**.
3. Paste the key into **API Key** and select **Save**. n8n tests the key at once by reading the voice list.

## Usage

### Speak a line

1. Add a **Manual Trigger** and an **Aniwaffle** node.
2. Write something in **Text**, for example `<happy>Welcome back!</happy> You did great today.` Japanese works the same way: `<happy>おかえりなさい！</happy> 今日もお疲れさま。`
3. Select **Execute step**, then **View** in the output to play the file.

[Tags](https://aniwaffle.com/docs/emotion-tags) such as `<happy>` or `[laughing]` direct the performance.

### Speak many lines

Give the node one item per line, for example from a spreadsheet. It speaks them one after the other, in order. No loop is needed. To number the files, set **File Name** to the expression `line-{{ $itemIndex + 1 }}`.

If one line cannot be spoken, the node stops, and the files it has already made are not passed on. To keep them, open **Settings** and set **On Error** to **Continue (using error output)**. The lines that failed then leave through a second output. n8n adds the fields of the input item there, so you can see which line it was. The reason is in `{{ $json.error.message }}`, with `description`, `status`, `code` and `requestId` next to it if there are any.

### Example workflow

[`examples/speak-lines.json`](https://github.com/NaryaAI/n8n-nodes-aniwaffle/blob/main/examples/speak-lines.json) speaks three English lines and sends any that fail to a separate output. Copy its content, paste it into an empty workflow and choose your credential in the **Aniwaffle** node.

### Let an AI Agent speak

Connect the output of an **AI Agent** node to an **Aniwaffle** node and set **Text** to the expression `{{ $json.output }}`. Thinking is left out only if it is marked with `<think>` or `<thinking>` tags. If your model marks it in another way, remove it before this node.

The node is not offered as a tool inside the agent, because n8n does not pass on files that come from tools.

## Troubleshooting

| Message | What to do |
| --- | --- |
| Invalid API key or token. | Replace the key in the credential. |
| The API key is empty, or has a space … | Copy the key again. Nothing was sent. |
| There is nothing to speak | **Text** is empty, or holds only an AI's thinking. |
| This generation exceeds the workspace character allowance. | The Free plan takes up to 500 characters per item. Split the text into several items. |
| voice_id … does not match any voice in this workspace. | Choose the voice from the list. A voice of a workspace works only with keys that have access to it. |
| This is not the ID of a Waffle model | Choose the model from the list, or enter an ID that starts with `waffle:`. |
| … is never closed, … is a stereo position tag | Correct the tags. See [Tags](https://aniwaffle.com/docs/emotion-tags). |
| Aniwaffle did not finish the audio in time | The request was cut off after about two minutes. A shorter text usually helps: split it into several items of up to 2,000 characters. |
| The answer from Aniwaffle is too large | The audio is over 128 MiB, about 11 minutes of stereo WAV. Choose MP3 or split the text. |
| Could not get an answer from Aniwaffle | Check that n8n can open `https://aniwaffle.com`. |

If Aniwaffle is busy, the node waits as long as Aniwaffle asks, up to a minute, and tries again up to three times. If you cancel the execution, it sends no further items.

## What leaves n8n

The node talks only to `https://aniwaffle.com` and follows no redirects.

- **Speech:** the prepared text, the voice ID, the model ID and the format.
- **Lists and the credential test:** a request for the voices or models, without any of your data.
- **Every request:** your API key, and `n8n/` with the version of this package as the client name.

n8n keeps the text and the audio in its execution data, as your n8n is set up to. See [Privacy](https://aniwaffle.com/privacy).

## Compatibility

Tested with n8n 3.7.6. The size limits need n8n 2.50.20 or later. The node has no runtime dependencies.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)
- [Aniwaffle documentation](https://aniwaffle.com/docs)

## License

[MIT](LICENSE)
