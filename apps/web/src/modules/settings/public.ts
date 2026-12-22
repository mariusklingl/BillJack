// What other web modules may use from the settings module.
export { settingsSections, type SettingsSection } from './sections.ts';
/** The units of the workspace (SET-07), e.g. for the unit field of a product or line item. */
export { useUnitsQuery } from './api.ts';
// The page frame with the sub-navigation, for settings pages that live in other modules.
export { SettingsFrame } from './components/SettingsFrame.tsx';
