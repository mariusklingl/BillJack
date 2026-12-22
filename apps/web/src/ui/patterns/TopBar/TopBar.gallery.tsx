import { Search } from 'lucide-react';
import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import { TopBar } from './TopBar.tsx';

function Gallery() {
  return (
    <GallerySection title="Leiste">
      <GalleryRow label="breit · Titel und Aktion">
        <TopBar title="Rechnungen" className="w-full">
          <Button variant="secondary" size="sm" icon={Search} shortcut="⌘K">
            Suchen
          </Button>
        </TopBar>
      </GalleryRow>
      <GalleryRow label="schmal · Navigationsknopf (zu)">
        <TopBar title="Rechnungen" onNavToggle={() => undefined} className="w-full" />
      </GalleryRow>
      <GalleryRow label="schmal · Navigationsknopf (offen)">
        <TopBar title="Rechnungen" onNavToggle={() => undefined} navOpen className="w-full" />
      </GalleryRow>
    </GallerySection>
  );
}

export const gallery = defineGallery({
  name: 'TopBar',
  summary: 'Leiste über dem Inhalt: Titel, Aktionen, Navigationsknopf mit aria-expanded',
  Gallery,
});
