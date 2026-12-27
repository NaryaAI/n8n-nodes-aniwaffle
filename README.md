# @aniwaffle/n8n-nodes-aniwaffle

This is the official n8n community node for [Aniwaffle](https://aniwaffle.com?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en). It turns text into anime-style character speech.

The same character voice speaks English and Japanese, with tags for emotion, whispering and sounds such as `[laughing]`. For ASMR and headphone listening, choose Waffle Stereo for native stereo speech and use position tags to place the voice near one ear, as in `<left:near><whispering>Can you hear me?</whispering></left:near>`. See [Stereo and positioning](https://aniwaffle.com/docs/stereo?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en).

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/n8n-community-license/) workflow automation platform.

[Installation](#installation) · [Without installing](#without-installing-a-package) · [Operations](#operations) · [Credentials](#credentials) · [Usage](#usage) · [Charges and retries](#charges-and-retries) · [Troubleshooting](#troubleshooting) · [What leaves n8n](#what-leaves-n8n) · [Compatibility](#compatibility) · [Resources](#resources)

## Installation

Search for **Aniwaffle** in the nodes panel of n8n. If it appears under **More from the community**, select it and then **Install**. This needs an owner or admin of the instance.

If it does not appear there, you can install it from npm on self-hosted n8n:

1. Start n8n with the environment variable `N8N_UNVERIFIED_PACKAGES_ENABLED=true`. With Docker, add `-e N8N_UNVERIFIED_PACKAGES_ENABLED=true` to `docker run`. Without it, n8n refuses to install unverified packages from npm on its settings page.
2. Sign in as the owner or an admin of the instance, go to **Instance settings** > **Community nodes** and select **Install a community node**. If other community nodes are already there, the button is called **Install**. If this page is missing or read-only, ask your instance administrator.
3. Enter `@aniwaffle/n8n-nodes-aniwaffle`.
4. Accept the notice about unverified code and select **Install**.

If your n8n runs in queue mode, [install the package from the command line](https://docs.n8n.io/integrations/community-nodes/installation-and-management/manual-installation) instead. More in n8n's [installation guide](https://docs.n8n.io/integrations/community-nodes/installation-and-management/gui-installation).

### Without installing a package

If you cannot install the node, for example on n8n Cloud when it is not in the nodes panel, use one of these workflow files. They need only the nodes that come with n8n.

- [`speak-a-line.json`](https://github.com/NaryaAI/n8n-nodes-aniwaffle/blob/main/examples/speak-a-line.json): one line, one WAV file.
- [`speak-many-lines.json`](https://github.com/NaryaAI/n8n-nodes-aniwaffle/blob/main/examples/speak-many-lines.json): one WAV file per nonblank row.

Copy the content of the file, paste it into an empty workflow and follow the note in it. Your API key goes into a **Bearer Auth** credential of n8n. Both workflows ran on self-hosted n8n 3.7.6.

These two workflow files can replay a completed line at no extra cost while the audio is available, for up to 24 hours. Run it again on the same date in the workflow’s time zone with the same Aniwaffle API key, text, voice, model and `take`. In the many-line workflow, keep the same row number too. Changing any of these, including the date or API key, can cost credits again. The [installed node has different retry rules](#charges-and-retries).

## Operations

**Generate Speech** turns the text of each input item into one audio file.

| Field | What it does |
| --- | --- |
| **Text** | The words to speak. Normally up to 500 characters on the Free plan. On paid plans, keep each item to about 2,000, because a request that takes longer than about two minutes is cut off. The node refuses more than 20,000. |
| **Voice** | Choose a character from the list, or enter a voice ID. The default is Kohana. Voices of your own workspace come after the built-in ones. |
| **Model** | Choose a model from the list or enter an ID starting with `waffle:`. The default is Waffle Mono 0.1 Flash Preview. For ASMR, choose Waffle Stereo 0.1 Preview. Your personal Free workspaces share three lifetime [Stereo trials](https://aniwaffle.com/docs/stereo?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en) of up to 30 seconds each. |
| **Options > File Name** | The name of the file, without the extension. The default is `speech`. |
| **Options > Output Format** | MP3 (default) or WAV. |
| **Options > Put Output File in Field** | The binary field that holds the file. The default is `data`. |

The Free plan is normally for personal use. For commercial use, you need paid access when you generate the audio, and a voice that allows it. Kohana, Miharu and Shiho do. Voices marked **(non-commercial)** do not. For a voice of your own workspace, see `commercial_use` in the [voice API](https://aniwaffle.com/docs/api-voices?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en). Details: [limits and commercial use](https://aniwaffle.com/docs/api-reference?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en#billing).

**Text**, **Voice** (By ID), **Model** (By ID) and the options accept expressions, so each item can have its own.

If you ask for MP3, the file can still arrive as WAV. Use `fileName` or the type of the binary file instead of assuming `.mp3`.

A successful item has the audio as a binary file, and `text`, `voice`, `model`, `fileName`, `durationMs` and `requestId` as JSON. `text` is the text that was sent.

### How the text is prepared

- **Thinking of an AI:** a block at the start of the text that is marked with `<think>` or `<thinking>` is left out. If its closing tag is missing, the whole text is left out. If only a closing tag is there, everything before it is left out. Thinking anywhere else is sent and spoken like any other text, so do not rely on this to keep something private.
- **Markdown:** simple links and images, such as `[words](https://example.org)`, keep only their words. Other kinds, such as reference links, are not recognized.
- **Tags:** [Waffle tags](https://aniwaffle.com/docs/emotion-tags?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en) and your own escapes (`\[`, `\<`, `\\`) stay. Every other `[`, `<` and `\` is escaped so that it is spoken.
- **Spaces** and line breaks at both ends are removed.

The character limits count the text after these steps.

## Credentials

You need an Aniwaffle account and an API key.

1. Create a key in [Aniwaffle Studio](https://aniwaffle.com/app/keys?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en).
2. In the **Aniwaffle** node, select **Connect to Aniwaffle**.
3. Paste the key into **API Key** and select **Save**. n8n tests the key at once by reading the voice list.

## Usage

### Speak a line

1. Add a **Manual Trigger** and an **Aniwaffle** node.
2. Write something in **Text**, for example `<happy>Welcome back!</happy> You did great today.` Japanese text works the same way, with the same tags.
3. Select **Execute step**, then **View** in the output to play the file.

[Tags](https://aniwaffle.com/docs/emotion-tags?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en) such as `<happy>` or `[laughing]` direct the performance.

### Speak many lines

Give the node one item per line, for example from a spreadsheet. It speaks them one after the other, in order. No loop is needed. To number the files, set **File Name** to the expression `line-{{ $itemIndex + 1 }}`.

If one line cannot be spoken, the node stops, and the files it has already made are not passed on. To keep them, open **Settings** and set **On Error** to **Continue (using error output)**. The lines that failed then leave through a second output. n8n adds the fields of the input item there, so you can see which line it was. The reason is in `{{ $json.error.message }}`, with `description`, `status`, `code` and `requestId` next to it if there are any.

### Example workflow

[`examples/speak-lines.json`](https://github.com/NaryaAI/n8n-nodes-aniwaffle/blob/main/examples/speak-lines.json) uses this node. It speaks three lines, two in English and one in Japanese, and sends any that fail to a separate output. Copy its content, paste it into an empty workflow and choose your credential in the **Aniwaffle** node.

### Let an AI Agent speak

Connect the output of an **AI Agent** node to an **Aniwaffle** node and set **Text** to the expression `{{ $json.output }}`. If its answers contain thinking, see [How the text is prepared](#how-the-text-is-prepared).

The node is not offered as a tool inside the agent, because n8n does not pass on files that come from tools.

## Charges and retries

Each new recording can use credits.

- **Retry On Fail:** if the answer to a line is lost and n8n runs the node again, the line is not charged twice. For the same request, Aniwaffle can return the earlier audio while it is available, for up to 24 hours. The other lines are not charged again either.
- With **Retry On Fail** and either **Continue** option, n8n 3.7.6 retries the whole node only if the first item fails. If the first succeeds, a later lost reply can leave an error and a charge without a file.
- If Aniwaffle itself failed to make the audio (an HTTP status of 500 or more), the retry can stop with "An earlier try of this line failed, or its audio is gone".
- **Running the workflow again** is a new execution and can charge lines again, also those that worked. **Retry** from the **Executions** list starts a new execution too and may charge again. Check your Aniwaffle [history](https://aniwaffle.com/app/usage?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en) first.

If Aniwaffle is busy (HTTP 429), the node itself waits and tries up to three more times. It waits as long as Aniwaffle asks, and stops at once if that is more than a minute. **Retry On Fail** can start another attempt sooner. If you cancel the execution, it sends no further items.

## Troubleshooting

| Message | What to do |
| --- | --- |
| Invalid API key or token. | Replace the key in the credential. |
| The API key is empty, or has a space … | Copy the key again. Nothing was sent. |
| There is nothing to speak | **Text** is empty, or holds only an AI's thinking. |
| This generation exceeds the workspace character allowance. | The Free plan normally takes up to 500 characters per item. Split the text into several items. |
| voice_id … does not match any voice in this workspace. | Choose the voice from the list. A voice of a workspace works only with keys that have access to it. |
| This is not the ID of a Waffle model | Choose the model from the list, or enter an ID that starts with `waffle:`. |
| … is never closed, … is a stereo position tag | Correct the tags. Position tags need the model Waffle Stereo. See [Tags](https://aniwaffle.com/docs/emotion-tags?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en). |
| Aniwaffle did not finish the audio in time | The request was cut off after about two minutes. A shorter text usually helps: split it into several items of up to 2,000 characters. |
| The answer from Aniwaffle is too large | The audio is over 128 MiB, about 11 minutes of stereo WAV. Choose MP3 or split the text. In a list, it is over 4 MiB: enter the ID instead. |
| Aniwaffle is still working on an earlier try of this line | Aniwaffle reported that an earlier request was still running. The node stopped waiting. You may already have been charged. Check your [history](https://aniwaffle.com/app/usage?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en) before running again. |
| This line has changed since an earlier try in the same execution | **Text**, the voice, the model or the format gave another value when n8n ran the node again, for example because of a random number or the time. The earlier try may be charged. |
| An earlier try of this line failed, or its audio is gone | It may be charged. Check your [history](https://aniwaffle.com/app/usage?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en), then run the workflow again. |
| Could not get an answer from Aniwaffle | Check that n8n can open `https://aniwaffle.com`. If the connection broke while Aniwaffle was speaking, the line may be charged. |

## What leaves n8n

The node sends its requests only to `https://aniwaffle.com` and follows no redirects.

- **Speech:** the prepared text, the voice ID, the model ID and the format. Also a hash that marks the line in this execution, so that it is charged once. The IDs of your n8n, workflow and execution cannot be read from it.
- **Lists and the credential test:** a request for the voices or models, without your text or your search words.
- **Every request:** your API key, and `n8n/` with the version of this package as the client name.

n8n keeps the text and the audio in its execution data, as your n8n is set up to, and gives them to the nodes that follow. See [Privacy](https://aniwaffle.com/privacy).

## Compatibility

Tested on n8n 3.7.6. The node has no runtime dependencies.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)
- [Aniwaffle documentation](https://aniwaffle.com/docs?utm_source=github&utm_medium=referral&utm_campaign=integration-n8n-en)

## License

[MIT](LICENSE)
