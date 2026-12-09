# Publico

Images with their paperwork.

Publico finds openly licensed images for the note you are in and saves them to your vault with their source, licence and credit. It starts from what the note already knows: its Wikidata item, its Wikipedia article, then its title.

I built it for Atlas, my study vault of art, design and history. Pictures are easy to find. Knowing where one came from, who made it and what you may do with it is the part that gets lost. Publico keeps that part with the file.

## Use

1. Open a note.
2. Run **Publico: Quick grab image for this note** to take the strongest open-licence match straight away. It only fills empty properties and offers Undo.
3. Run **Publico: Find image for this note** to see the candidates, filter them by licence and review exactly what will be written.
4. To add shortcuts, go to **Settings → Hotkeys** and search for Publico. None is assigned by default.

## What it writes

The image goes to your image folder as `title-hash.ext`. An identical file already in the vault is reused, not copied.

With **Set as cover**, Publico writes the cover and its record: image source, image licence, credit, image status and commercial use. Every property name can be changed or switched off.

- Filled properties are kept. Choosing a new cover replaces the image fields together, so the record always describes the file on the note.
- Commercial use is always written as `not-cleared`. An open licence on a photograph is not clearance for the work in it, so Publico leaves that decision to you.
- A specimen block (the image, its credit and licence, tagged `^specimen`) is added only when you ask for it.

## Sources

Wikidata (image, P18), the lead image of the Wikipedia article and Wikimedia Commons search. Lead images that are not on Commons, such as fair-use uploads, are skipped. Public domain, CC0, CC BY, CC BY-SA and non-commercial or non-free images are shown by default; the last group is useful for private study, and each image keeps its real licence. Turn any group off with the pills in Find image. Publico remembers your choice.

Only the note's title, its makers, its Wikidata ID or Wikipedia link, or what you type, are sent to Wikimedia. Nothing else leaves your vault.

## Settings

**Preset.** Generic writes cover, image source, image licence and credit. Atlas adds image status, artwork rights, commercial use and Wikidata ID, and saves to `90 Assets`.

**Licences, minimum width, Wikipedia language, Commons search, Wikidata ID, specimen block.** Each can be changed or turned off.

## Licence

MIT. Images keep their own licences.
