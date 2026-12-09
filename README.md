# Publico

Every picture has a past.

![Publico cover: Loïe Fuller dancing, with its source, licence and credit](artwork/publico-cover.png)

*Cover photograph: Samuel Joshua Beckett, Loïe Fuller dancing, about 1900. The Metropolitan Museum of Art, public domain.*

Publico finds images for the note you are in and saves them to your vault with their source, licence and credit.

Pictures are easy to find. Remembering where they came from, who made them and how they may be used is harder. Publico keeps that information with the note.

I built it for Atlas, my personal study of art, design and history.

By WOOD OFFICE.

## Use

1. Open a note.
2. Run **Publico: Quick grab image for this note** to take the strongest match from the note's own Wikidata item or Wikipedia article. It only fills empty properties, and you can undo it.
3. Run **Publico: Find image for this note** to browse a contact sheet of candidates. Use the arrow keys to move, Enter or click to set the cover (you can undo it), and Space, ⌘Y or ⌘-click to look closer.
4. Assign shortcuts in **Settings → Hotkeys**. None are assigned by default.

## Find

Publico starts with what your note already knows: its Wikidata item, its Wikipedia article and its title.

Results come in order of evidence: the Wikidata image, the Wikipedia lead image, a work's own record at the Met or the Art Institute of Chicago (found through Wikidata), Commons files that show the subject, its Commons category, then searches of museums, archives and Commons by name. Scroll for more.

Sources: Wikimedia (Wikidata, Wikipedia, Commons), Art Institute of Chicago, the Met, Cleveland Museum of Art, SMK (National Gallery of Denmark), Rijksmuseum, Library of Congress and Openverse. Add a free key in settings to include the Smithsonian, Europeana and Harvard Art Museums.

For a person, photographs of them rank above things named after them. For a work, the museum's own scan ranks first.

## Keep

**Set as cover** saves the image and records its:

- Source
- Licence
- Credit
- Image status
- Commercial-use status
- Wikidata ID, if the note has none and the match found one

Property names are configurable, and each can be switched off. Filled properties are kept, with one exception: when you choose a new cover, the image properties are replaced together, so the record always describes the file on the note.

Identical image files are reused rather than duplicated. **Show image in the note** embeds the image under the properties, tagged `^specimen`, with an optional credit line. If the note already embeds its old cover that way, the embed is updated.

## Rights

Publico records the licence each image actually carries. By default it shows public domain, CC0, CC BY and CC BY-SA images.

Turn on **Non-commercial and non-free** to also see images with restricted or unknown terms, such as many Wikipedia portraits. They are labelled as non-free and are meant for private study. Publico remembers which licences you show.

An open licence on a photograph does not necessarily grant permission to reproduce the artwork it shows. Publico therefore marks commercial use as `not-cleared` on every image it saves. It never marks anything as cleared.

Check the original source before publishing or reusing an image.

## Settings

**Presets.** Start with Generic or Atlas and adapt them to your vault. Atlas saves to `90 Assets`, writes every property, shows the image in the note and includes non-free images.

**Properties.** Choose which properties to write and what to call them.

**Images.** Set the image folder, the minimum width and the licences shown.

**Sources.** Switch each museum, archive and image library on or off, and add keys for the ones that need them.

**Search.** Set the Wikipedia language and whether to fill an empty Wikidata ID.

## Privacy

Publico sends only what it needs to the sources you have switched on: the note's title, its first maker, its Wikidata ID or Wikipedia link, or what you type. Keys you add are sent only to their own service. Nothing else leaves your vault.

## Licence

MIT · WOOD OFFICE. Images keep their own licences.
