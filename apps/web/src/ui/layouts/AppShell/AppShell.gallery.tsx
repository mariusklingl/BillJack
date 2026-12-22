import { FileText, Home, Search } from 'lucide-react';
import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import {
  Sidebar,
  SidebarAccount,
  SidebarNav,
  SidebarSearch,
} from '../../patterns/Sidebar/index.ts';
import { TopBar } from '../../patterns/TopBar/index.ts';
import { AppShell } from './AppShell.tsx';

// A whole page in a frame: `h-paper-preview` instead of the full screen height.
function Gallery() {
  return (
    <GallerySection title="Rahmen">
      <GalleryRow label="breit · Spalte, Leiste, Inhalt (Seite scrollt im Inhalt)">
        <div className="w-full overflow-hidden rounded-panel border-hairline border-line">
          <AppShell
            className="h-paper-preview"
            sidebar={({ collapsed, setCollapsed }) => (
              <Sidebar
                collapsed={collapsed}
                onCollapsedChange={setCollapsed}
                brand={<a href="/">BillJack</a>}
              >
                <SidebarSearch label="Suchen und Befehle" placeholder="Suchen" shortcut="⌘K" />
                <SidebarNav
                  label="Hauptnavigation"
                  currentPath="/invoices"
                  linkComponent={({ href, className, children, ...rest }) => (
                    <a href={href} className={className} {...rest}>
                      {children}
                    </a>
                  )}
                  items={[
                    { id: 'home', label: 'Start', icon: Home, href: '/' },
                    { id: 'invoices', label: 'Rechnungen', icon: FileText, href: '/invoices' },
                  ]}
                />
                <SidebarAccount name="Jana Petersen" detail="Nordlicht Webstudio" initials="JP" />
              </Sidebar>
            )}
            topBar={() => (
              <TopBar title="Rechnungen">
                <Button variant="secondary" size="sm" icon={Search} shortcut="⌘K">
                  Suchen
                </Button>
              </TopBar>
            )}
          >
            <h1 className="text-page m-0">Rechnungen</h1>
            <p className="text-muted">Der Inhalt der Seite.</p>
          </AppShell>
        </div>
      </GalleryRow>
    </GallerySection>
  );
}

export const gallery = defineGallery({
  name: 'AppShell',
  summary:
    'Rahmen hinter der Anmeldung: Sprunglink, Spalte (unter 768 px ein Drawer), Leiste, Inhalt',
  Gallery,
});
