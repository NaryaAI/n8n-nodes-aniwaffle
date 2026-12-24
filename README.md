# @aniwaffle/n8n-nodes-aniwaffle

This is an n8n community node. It lets you generate character speech with [Aniwaffle](https://aniwaffle.com) in your n8n workflows. Aniwaffle is a text-to-speech service with anime-style voices.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/n8n-community-license/) workflow automation platform.

[Installation](#installation) · [Operations](#operations) · [Credentials](#credentials) · [Usage](#usage) · [Troubleshooting](#troubleshooting) · [Compatibility](#compatibility) · [Resources](#resources)

## Installation

**n8n Cloud, or self-hosted:** if the node is verified, search for "Aniwaffle" in the nodes panel and select **Install**. Only an owner or admin of the instance can do this.

**Self-hosted, before the node is verified:** n8n blocks unverified packages by default. Start n8n with the environment variable `N8N_UNVERIFIED_PACKAGES_ENABLED=true`. Then:

1. Go to **Settings** > **Community nodes** and select **Install a community node**.
2. Enter `@aniwaffle/n8n-nodes-aniwaffle`.
3. Accept the notice about unverified code and select **Install**.

More in n8n's [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/).

## Operations

**Generate Speech** turns the text of each input item into one audio file.

| Field | What it does |
| --- | --- |
| **Text** | The words to speak. Up to 500 characters on the Free plan. On paid plans, keep each item to about 2,000, because a request that takes longer than about two minutes is cut off. |
| **Voice** | Choose a character from the list, or enter a voice ID. The default is Kohana. Your workspace's own voices come after the built-in ones. |
| **Model** | Choose a model from the list, or enter a model ID. The default is Waffle Mono Flash. |
| **Options > File Name** | The name of the file, without the extension. The default is `speech`. |
| **Options > Output Format** | MP3 (default) or WAV. |
| **Options > Put Output File in Field** | The binary field that holds the file. The default is `data`. |

Each output item has the audio as a binary file, and `text`, `voice`, `model`, `fileName`, `durationMs` and `requestId` as JSON.

Kohana, Miharu and Shiho are cleared for commercial use. Voices marked **(non-commercial)** are not. See [Voices](https://aniwaffle.com/docs/voices).

## Credentials

You need an Aniwaffle account and an API key.

1. Create a key in [Aniwaffle Studio](https://aniwaffle.com/app/keys).
2. In the **Aniwaffle** node, select **Connect to Aniwaffle**.
3. Paste the key into **API Key** and select **Save**. n8n tests the key at once.

## Usage

### Speak a line

1. Add a **Manual Trigger** and an **Aniwaffle** node.
2. Write something in **Text**, for example `<happy>おかえりなさい！</happy> 今日もお疲れさま。`
3. Select **Execute step**, then **View** in the output to play the file.

[Tags](https://aniwaffle.com/docs/emotion-tags) such as `<happy>` or `[laughing]` direct the performance.

### Speak many lines

Give the node one item per line, for example from a spreadsheet. It speaks them one after the other, in order. No loop is needed. To number the files, set **File Name** to the expression `line-{{ $itemIndex + 1 }}`.

If one line cannot be spoken, the node stops, and the files it has already made are not passed on. To keep them, open **Settings** and set **On Error** to **Continue (using error output)**. The lines that failed then leave through a second output, together with the reason.

### Example workflow

[`examples/speak-lines.json`](https://github.com/NaryaAI/n8n-nodes-aniwaffle/blob/main/examples/speak-lines.json) speaks three lines and sends any that fail to a separate output. Copy its content, paste it into an empty workflow and choose your credential in the **Aniwaffle** node.

### Let an AI Agent speak

Connect the output of an **AI Agent** node to an **Aniwaffle** node and set **Text** to the expression `{{ $json.output }}`.

The node is not offered as a tool inside the agent, because n8n does not pass on files that come from tools.

## Troubleshooting

| Message | What to do |
| --- | --- |
| Invalid API key or token. | Replace the key in the credential. |
| This generation exceeds the workspace character allowance. | The Free plan takes up to 500 characters per item. Split the text into several items. |
| voice_id … does not match any voice in this workspace. | Choose the voice from the list. A voice ID works only with keys of the same workspace. |
| … is not a Waffle tag | Correct the tag. To speak a bracket, write `\[` or `\<`. |
| Aniwaffle did not finish the audio in time | The text is too long for one request. Split it into several items of up to 2,000 characters. |
| Could not get an answer from Aniwaffle | Check that n8n can open `https://aniwaffle.com`. |

If your workspace is busy with other speech, the node waits and tries again up to three times before it stops.

## Compatibility

Tested with n8n 3.7.6. The node has no runtime dependencies.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)
- [Aniwaffle documentation](https://aniwaffle.com/docs)

## License

[MIT](LICENSE)
