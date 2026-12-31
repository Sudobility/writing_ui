import { vi } from 'vitest';
import { overlaySpecs } from './overlays-spec';

// As React Native runs them: `UI_PLATFORM` off the web. The contract's
// components are the web's here (jsdom): what is checked is what the shared
// overlays hand them.
vi.mock('@sudobility/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@sudobility/ui')>()),
  UI_PLATFORM: 'ios',
}));

overlaySpecs('native');
