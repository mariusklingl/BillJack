import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { Home, KeyRound, LogOut, Moon, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { appText } from '../i18n/app.ts';
import {
  AppShell,
  Button,
  CommandGroup,
  CommandItem,
  CommandPalette,
  Menu,
  Sidebar,
  SidebarAccount,
  SidebarNav,
  SidebarSearch,
  TopBar,
  setThemeChoice,
  useCommandPaletteShortcut,
  useThemeChoice,
  type SidebarItem,
  type SidebarLinkProps,
} from '../ui/index.ts';
import type { ModuleCommand } from '../modules/kernel/public.ts';
import { SearchResultGroups } from '../modules/search/public.ts';
import { webModules } from './module-list.ts';
import { buildRegistry } from './registry.ts';
import { useSession } from './session.ts';
import { useSessionActions } from './session-actions.ts';

function NavLink({ href, className, children, ...rest }: SidebarLinkProps) {
  return (
    <Link to={href} className={className} {...rest}>
      {children}
    </Link>
  );
}

// `overview` (start page, work list) stands at the top without a heading.
const SECTION_LABELS = {
  sales: appText('navSectionSales'),
  documents: appText('navSectionDocuments'),
  taxes: appText('navSectionTaxes'),
  masterData: appText('navSectionMasterData'),
  manage: appText('navSectionManage'),
};

/** The frame of every page behind the sign-in: navigation, bar, user menu, command palette. */
export function AppFrame() {
  const session = useSession();
  const actions = useSessionActions();
  const navigate = useNavigate();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const [theme] = useThemeChoice();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<readonly string[]>([]);
  useCommandPaletteShortcut(() => {
    setPaletteOpen((open) => !open);
  });

  const role = session?.activeWorkspace?.role ?? null;
  const registry = useMemo(() => buildRegistry(webModules, role), [role]);
  const items: SidebarItem[] = useMemo(
    () => [
      { id: 'home', label: appText('navHome'), icon: Home, href: '/' },
      ...registry.navigation.map(({ id, label, icon, href, match, section, children }) => ({
        id,
        label,
        icon,
        href,
        ...(match === undefined ? {} : { match }),
        ...(section === 'overview' ? {} : { section }),
        ...(children
          ? {
              children: children.map(({ id: childId, label: l, href: h }) => ({
                id: childId,
                label: l,
                href: h,
              })),
            }
          : {}),
      })),
    ],
    [registry],
  );
  if (!session) return null;

  const dark = theme === 'dark';
  const go = (href: string) => {
    void navigate({ to: href });
  };
  const closePalette = () => {
    setPaletteOpen(false);
    setQuery('');
  };
  const run = (id: string, action: () => void) => () => {
    setRecent((list) => [id, ...list.filter((entry) => entry !== id)].slice(0, 3));
    closePalette();
    action();
  };

  const kernelCommands: ModuleCommand[] = [
    {
      id: 'kernel-theme',
      title: appText('paletteToggleTheme'),
      group: 'actions',
      icon: Moon,
      keywords: ['dunkel', 'hell', 'theme'],
      run: () => {
        setThemeChoice(dark ? 'light' : 'dark');
      },
    },
    {
      id: 'kernel-sign-out',
      title: appText('paletteSignOut'),
      group: 'actions',
      icon: LogOut,
      run: () => {
        void actions.signOut();
      },
    },
    {
      id: 'kernel-account',
      title: appText('paletteOpenAccount'),
      group: 'goTo',
      icon: KeyRound,
      keywords: ['konto', 'passwort', 'sicherheit', 'profil'],
      run: ({ navigate: to }) => {
        to('/account');
      },
    },
  ];
  const commands = [...registry.commands, ...kernelCommands];
  const goTo = [
    ...items.map((item) => ({
      id: `nav-${item.id}`,
      title: item.label,
      icon: item.icon,
      href: item.href,
    })),
  ];
  const actionCommands = commands.filter((command) => command.group === 'actions');
  const goToCommands = commands.filter((command) => command.group === 'goTo');
  const recentCommands = recent
    .map((id) => commands.find((command) => command.id === id))
    .filter((command): command is ModuleCommand => command !== undefined);

  const title =
    path === '/account'
      ? appText('accountTitle')
      : (items
          .map((item) => ({ label: item.label, prefix: item.match ?? item.href }))
          .filter(
            ({ prefix }) => prefix !== '/' && (path === prefix || path.startsWith(`${prefix}/`)),
          )
          .sort((a, b) => b.prefix.length - a.prefix.length)[0]?.label ?? appText('navHome'));

  return (
    <>
      <AppShell
        skipLabel={appText('skipToContent')}
        drawerLabel={appText('navLabel')}
        sidebar={({ collapsed, setCollapsed, drawer }) => (
          <Sidebar
            collapsed={collapsed}
            {...(drawer ? {} : { onCollapsedChange: setCollapsed })}
            brand={<Link to="/">{appText('product')}</Link>}
            collapseLabel={appText('navCollapse')}
            expandLabel={appText('navExpand')}
          >
            <SidebarSearch
              label={appText('navSearch')}
              placeholder={appText('navSearchPlaceholder')}
              shortcut="⌘K"
              onClick={() => {
                setPaletteOpen(true);
              }}
            />
            <SidebarNav
              label={appText('navLabel')}
              items={items}
              currentPath={path}
              linkComponent={NavLink}
              sectionLabels={SECTION_LABELS}
            />
            <Menu
              align="start"
              side="top"
              trigger={
                <SidebarAccount
                  name={session.user.name}
                  detail={session.activeWorkspace?.name}
                  initials={session.user.initials}
                />
              }
            >
              <Menu.Group label={session.user.email}>
                <Menu.Item
                  icon={KeyRound}
                  onSelect={() => {
                    go('/account');
                  }}
                >
                  {appText('profileAndSecurity')}
                </Menu.Item>
              </Menu.Group>
              <Menu.Separator />
              <Menu.Group label={appText('workspaces')}>
                <Menu.RadioGroup
                  label={appText('workspaces')}
                  value={session.activeWorkspace?.id ?? ''}
                  onValueChange={(id) => {
                    const workspace = session.workspaces.find((entry) => entry.id === id);
                    if (workspace && id !== session.activeWorkspace?.id) {
                      void actions.switchWorkspace(workspace.id, workspace.name);
                    }
                  }}
                >
                  {session.workspaces.map((workspace) => (
                    <Menu.RadioItem key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </Menu.RadioItem>
                  ))}
                </Menu.RadioGroup>
              </Menu.Group>
              <Menu.Separator />
              <Menu.Item
                icon={Moon}
                onSelect={() => {
                  setThemeChoice(dark ? 'light' : 'dark');
                }}
              >
                {appText('darkTheme')}
                <span className="sr-only"> {dark ? appText('stateOn') : appText('stateOff')}</span>
              </Menu.Item>
              <Menu.Item
                icon={LogOut}
                onSelect={() => {
                  void actions.signOut();
                }}
              >
                {appText('signOut')}
              </Menu.Item>
            </Menu>
          </Sidebar>
        )}
        topBar={({ drawerOpen, toggleDrawer, drawerId, narrow }) => (
          <TopBar
            title={title}
            navOpen={drawerOpen}
            navControls={drawerId}
            navLabel={appText('navOpen')}
            {...(narrow ? { onNavToggle: toggleDrawer } : {})}
          >
            <Button
              variant="secondary"
              size="sm"
              icon={Search}
              shortcut="⌘K"
              onClick={() => {
                setPaletteOpen(true);
              }}
            >
              {appText('navSearchPlaceholder')}
            </Button>
          </TopBar>
        )}
      >
        <Outlet />
      </AppShell>
      <CommandPalette
        open={paletteOpen}
        onOpenChange={(next) => {
          if (next) setPaletteOpen(true);
          else closePalette();
        }}
        query={query}
        onQueryChange={setQuery}
        label={appText('paletteLabel')}
        placeholder={appText('palettePlaceholder')}
        emptyLabel={appText('paletteEmpty')}
        footer={appText('paletteHints')}
      >
        {recentCommands.length > 0 && query === '' ? (
          <CommandGroup heading={appText('paletteGroupRecent')}>
            {recentCommands.map((command) => (
              <CommandItem
                key={`recent-${command.id}`}
                id={`recent-${command.id}`}
                title={command.title}
                icon={command.icon}
                {...(command.shortcut ? { shortcut: command.shortcut } : {})}
                onSelect={run(command.id, () => {
                  command.run({ navigate: go });
                })}
              />
            ))}
          </CommandGroup>
        ) : null}
        <CommandGroup heading={appText('paletteGroupActions')}>
          {actionCommands.map((command) => (
            <CommandItem
              key={command.id}
              id={command.id}
              title={command.title}
              icon={command.icon}
              {...(command.shortcut ? { shortcut: command.shortcut } : {})}
              {...(command.keywords ? { keywords: command.keywords } : {})}
              onSelect={run(command.id, () => {
                command.run({ navigate: go });
              })}
            />
          ))}
        </CommandGroup>
        <CommandGroup heading={appText('paletteGroupGoTo')}>
          {goTo.map((entry) => (
            <CommandItem
              key={entry.id}
              id={entry.id}
              title={entry.title}
              icon={entry.icon}
              onSelect={run(entry.id, () => {
                go(entry.href);
              })}
            />
          ))}
          {goToCommands.map((command) => (
            <CommandItem
              key={command.id}
              id={command.id}
              title={command.title}
              icon={command.icon}
              {...(command.keywords ? { keywords: command.keywords } : {})}
              onSelect={run(command.id, () => {
                command.run({ navigate: go });
              })}
            />
          ))}
        </CommandGroup>
        <SearchResultGroups
          query={query}
          onOpen={({ to, search }) => {
            closePalette();
            void navigate({ to, ...(search ? { search } : {}) });
          }}
        />
      </CommandPalette>
    </>
  );
}
