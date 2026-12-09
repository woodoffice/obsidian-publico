import { PluginSettingTab, type App, type SettingDefinitionItem, type SettingGroupItem } from 'obsidian';
import { LICENCE_LABELS } from './licence.ts';
import type PublicoPlugin from './main.ts';
import { ROLES, type Role } from './record.ts';
import { applyPreset, normalizeSettings, ROLE_LABELS, type PresetName } from './settings.ts';
import type { LicenceClass } from './types.ts';
import { SOURCE_IDS, SOURCE_INFO, type KeyedSource, type SourceId } from './providers/museums.ts';

const LICENCES: LicenceClass[] = ['pd', 'cc0', 'by', 'by-sa', 'nc', 'nd'];

/** Nested values use flat keys: on.<role>, prop.<role>, lic.<class>. */
export class PublicoSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: PublicoPlugin) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const s = () => this.plugin.settings;
    return [
      { name: 'Preset', desc: 'Sets the property names and image folder. Choose Atlas for the Atlas vault conventions.', control: { type: 'dropdown', key: 'preset', options: { generic: 'Generic', atlas: 'Atlas' } } },
      { name: 'Image folder', desc: 'Leave empty to use the attachment folder set in Obsidian.', control: { type: 'folder', key: 'assetFolder' } },
      {
        type: 'group', heading: 'Properties',
        items: ROLES.map((role): SettingGroupItem => ({ name: ROLE_LABELS[role], control: { type: 'toggle', key: `on.${role}` } })),
      },
      {
        type: 'group', heading: 'Property names',
        items: ROLES.map((role): SettingGroupItem => ({ name: ROLE_LABELS[role], control: { type: 'text', key: `prop.${role}` }, visible: () => s().mapping[role].enabled })),
      },
      { name: 'Not cleared value', desc: 'Written to commercial use with every new image. Publico never clears rights.', control: { type: 'text', key: 'notClearedValue' }, visible: () => s().mapping.commercialUse.enabled },
      {
        type: 'group', heading: 'Licences shown',
        items: LICENCES.map((lc): SettingGroupItem => ({ name: lc === 'nc' ? 'Non-commercial and non-free' : LICENCE_LABELS[lc], desc: lc === 'nc' ? 'Also shows fair-use and unknown-licence images, such as many Wikipedia portraits. For private study only.' : undefined, control: { type: 'toggle', key: `lic.${lc}` } })),
      },
      {
        type: 'group', heading: 'Sources',
        items: [
          { name: 'Wikimedia', desc: 'Wikidata, Wikipedia and Commons. Always on.', control: { type: 'toggle', key: 'wikimedia', disabled: true } },
          ...SOURCE_IDS.flatMap((id): SettingGroupItem[] => {
            const info = SOURCE_INFO[id];
            const items: SettingGroupItem[] = [{ name: info.name, desc: info.desc, control: { type: 'toggle', key: `src.${id}` } }];
            if (info.key) items.push({ name: `${info.name} key`, control: { type: 'text', key: `key.${id}` }, visible: () => s().sources[id] });
            return items;
          }),
        ],
      },
      {
        type: 'group', heading: 'Matching',
        items: [
          { name: 'Minimum width', desc: 'Quick grab skips smaller images. Find image dims them.', control: { type: 'number', key: 'minWidth', min: 0, max: 6000, step: 100 } },
          { name: 'Wikipedia language', desc: 'A language code such as en, sv or ja.', control: { type: 'text', key: 'language' } },
          { name: 'Search Commons in find image', desc: 'Search Commons by name when Wikidata and Wikipedia find fewer than three images.', control: { type: 'toggle', key: 'searchByDefault' } },
          { name: 'Fill an empty Wikidata ID', desc: 'Record the Wikidata ID found through the note’s Wikipedia article.', control: { type: 'toggle', key: 'fillWikidata' } },
          { name: 'Show image in the note', desc: 'Embed the cover in the note body, tagged ^specimen so other notes can reuse it. If the note already embeds its old cover this way, the embed is updated.', control: { type: 'toggle', key: 'specimenBlock' } },
          { name: 'Image position', control: { type: 'dropdown', key: 'specimenPosition', options: { top: 'Under the properties', end: 'End of the note' } }, visible: () => s().specimenBlock },
          { name: 'Caption', desc: 'Add a line with credit, licence and commercial use under the image.', control: { type: 'toggle', key: 'specimenCaption' }, visible: () => s().specimenBlock },
        ],
      },
    ];
  }

  getControlValue(key: string): unknown {
    const s = this.plugin.settings;
    const [kind, rest] = key.split('.') as [string, string | undefined];
    if (kind === 'on' && rest) return s.mapping[rest as Role].enabled;
    if (kind === 'prop' && rest) return s.mapping[rest as Role].property;
    if (kind === 'lic' && rest) return s.licences.includes(rest as LicenceClass);
    if (key === 'wikimedia') return true;
    if (kind === 'src' && rest) return s.sources[rest as SourceId];
    if (kind === 'key' && rest) return s.keys[rest as KeyedSource];
    return (s as unknown as Record<string, unknown>)[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.plugin.settings;
    const [kind, rest] = key.split('.') as [string, string | undefined];
    if (key === 'preset') {
      this.plugin.settings = applyPreset(s, value as PresetName);
    } else if (kind === 'on' && rest) {
      s.mapping[rest as Role].enabled = value === true;
    } else if (kind === 'prop' && rest) {
      if (typeof value === 'string' && value.trim()) s.mapping[rest as Role].property = value.trim();
    } else if (key === 'wikimedia') {
      return;
    } else if (kind === 'src' && rest) {
      s.sources[rest as SourceId] = value === true;
    } else if (kind === 'key' && rest) {
      s.keys[rest as KeyedSource] = typeof value === 'string' ? value.trim() : '';
    } else if (kind === 'lic' && rest) {
      const lc = rest as LicenceClass;
      s.licences = value === true ? [...new Set([...s.licences, lc])] : s.licences.filter((x) => x !== lc);
    } else {
      this.plugin.settings = normalizeSettings({ ...s, [key]: value });
    }
    await this.plugin.saveSettings();
    if (key === 'preset' || key === 'specimenBlock' || kind === 'on' || kind === 'src') this.update();
  }
}
