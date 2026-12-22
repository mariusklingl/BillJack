import { FileText, Home, Settings, Users } from 'lucide-react';
import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import {
  Sidebar,
  SidebarAccount,
  SidebarNav,
  SidebarSearch,
  type SidebarItem,
  type SidebarLinkProps,
} from './Sidebar.tsx';

function Link({ href, className, children, ...rest }: SidebarLinkProps) {
  return (
    <a href={href} className={className} {...rest}>
      {children}
    </a>
  );
}

const items: SidebarItem[] = [
  { id: 'home', label: 'Start', icon: Home, href: '/' },
  {
    id: 'invoices',
    label: 'Rechnungen',
    icon: FileText,
    href: '/invoices',
    section: 'sales',
    children: [
      { id: 'all', label: 'Alle', href: '/invoices' },
      { id: 'new', label: 'Neu', href: '/invoices/new' },
    ],
  },
  { id: 'contacts', label: 'Kontakte', icon: Users, href: '/contacts', section: 'masterData' },
  { id: 'settings', label: 'Einstellungen', icon: Settings, href: '/settings', section: 'manage' },
];
const labels = { sales: 'Verkauf', masterData: 'Stammdaten', manage: 'Verwalten' };
const brand = <a href="/">BillJack</a>;

function Column({ collapsed, path }: { collapsed: boolean; path: string }) {
  return (
    <Sidebar
      collapsed={collapsed}
      onCollapsedChange={() => undefined}
      brand={brand}
      className="h-paper-preview"
    >
      <SidebarSearch label="Suchen und Befehle" placeholder="Suchen" shortcut="⌘K" />
      <SidebarNav
        label="Hauptnavigation"
        items={items}
        currentPath={path}
        linkComponent={Link}
        sectionLabels={labels}
      />
      <SidebarAccount name="Jana Petersen" detail="Nordlicht Webstudio" initials="JP" />
    </Sidebar>
  );
}

function Gallery() {
  return (
    <GallerySection title="Spalte">
      <GalleryRow label="ausgeklappt · Rechnungen aktiv, mit Unterpunkten" className="items-start">
        <Column collapsed={false} path="/invoices/new" />
      </GalleryRow>
      <GalleryRow label="eingeklappt · nur Symbole" className="items-start">
        <Column collapsed path="/contacts" />
      </GalleryRow>
    </GallerySection>
  );
}

export const gallery = defineGallery({
  name: 'Sidebar',
  summary:
    'Navigationsspalte: Suche, Einträge als Daten mit Abschnitten und Unterpunkten, Konto · ausgeklappt und eingeklappt',
  Gallery,
});
