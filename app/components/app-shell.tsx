"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOutAction } from "@/app/actions/auth";
import { useTheme } from "@/app/components/theme-provider";

type AppShellProps = {
  children: ReactNode;
  datasetCount: number | null;
};

type NavigationItem = {
  label: string;
  href: string;
  icon: string;
  disabled?: boolean;
};

type WorkspaceNavigation = {
  label: string;
  items: NavigationItem[];
};

const navigation: NavigationItem[] = [
  { label: "Dashboard", href: "/", icon: "\u2302" },
  { label: "My datasets", href: "/datasets", icon: "\u25A4" },
  { label: "Analysis", href: "/analysis", icon: "\u2301" },
  { label: "Visualizations", href: "/visualizations", icon: "\u25A5" },
  { label: "Reports", href: "#", icon: "\u25A7", disabled: true },
];

function getWorkspaceNavigation(pathname: string): WorkspaceNavigation {
  if (pathname.startsWith("/analysis")) {
    return {
      label: "Analysis",
      items: [
        { label: "Overview", href: "/analysis", icon: "\u2302" },
      ],
    };
  }

  if (pathname.startsWith("/visualizations")) {
    const hasSelectedDataset = /^\/visualizations\/[^/]+/.test(pathname);

    return {
      label: "Visualizations",
      items: [
        { label: "Overview", href: "/visualizations", icon: "\u2302" },
        ...(hasSelectedDataset
          ? [{ label: "Chart Studio", href: pathname, icon: "\u25A5" }]
          : []),
      ],
    };
  }

  if (pathname.startsWith("/datasets")) {
    return {
      label: "Datasets",
      items: [
        { label: "Dataset library", href: "/datasets", icon: "\u25A4" },
      ],
    };
  }

  return {
    label: "Dashboard",
    items: [
      { label: "Overview", href: "/#overview", icon: "\u2302" },
    ],
  };
}
export default function AppShell({
  children,
  datasetCount,
}: AppShellProps) {
  const { theme, cycleTheme } = useTheme();
  const pathname = usePathname();

  const [navigationOpen, setNavigationOpen] = useState(false);
  const [hoveredWorkspacePath, setHoveredWorkspacePath] = useState<string | null>(null);
  const [navigationPinned, setNavigationPinned] = useState(false);
  const [focusMode, setFocusMode] = useState(false);

  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isDashboard = pathname === "/";
  const isDatasets = pathname.startsWith("/datasets");
  const isAnalysis = pathname.startsWith("/analysis");
  const isVisualizations = pathname.startsWith("/visualizations");

  const workspace = getWorkspaceNavigation(hoveredWorkspacePath ?? pathname);


  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelClose();

    if (navigationPinned) return;

    setNavigationOpen(false);
    setHoveredWorkspacePath(null);
  }, [cancelClose, navigationPinned]);

  const openNavigation = useCallback(() => {
    cancelClose();
    setNavigationOpen(true);
  }, [cancelClose]);

  const closeNavigation = useCallback(() => {
    cancelClose();
    if (!navigationPinned) {
      setNavigationOpen(false);
      setHoveredWorkspacePath(null);
    }
  }, [cancelClose, navigationPinned]);

  const togglePin = () => {
    cancelClose();

    setNavigationPinned((current) => {
      const next = !current;
      setNavigationOpen(next);
      return next;
    });
  };

  const exitFocusMode = useCallback(() => {
    setFocusMode(false);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (focusMode) {
          exitFocusMode();
        } else if (!navigationPinned) {
          setNavigationOpen(false);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [focusMode, navigationPinned, exitFocusMode]);

  useEffect(() => {
    return () => {
      if (closeTimer.current !== null) {
        clearTimeout(closeTimer.current);
      }
    };
  }, []);

  const handleNavigationClick = () => {
    if (!navigationPinned) {
      setNavigationOpen(false);
      setHoveredWorkspacePath(null);
    }
  };

  const breadcrumb = isAnalysis
    ? "Analysis"
    : isVisualizations
      ? "Visualizations"
      : isDatasets
        ? "My Datasets"
        : "Dashboard";

  return (
    <main className={`ih-shell${focusMode ? " is-focus-mode" : ""}`}>
      {!focusMode && (
        <>
          <aside
            className="ih-primary-rail"
            aria-label="Primary navigation"
            onMouseLeave={scheduleClose}
            onBlurCapture={(event) => {
              if (
                !event.currentTarget.contains(event.relatedTarget as Node | null)
              ) {
                scheduleClose();
              }
            }}
          >
            <Link
              className="ih-rail-brand"
              href="/"
              aria-label="InsightHub home"
              onClick={() => {
                cancelClose();
                setNavigationPinned(false);
                setNavigationOpen(false);
                setHoveredWorkspacePath(null);
              }}
            >
              I
            </Link>

            <nav className="ih-rail-navigation">
              {navigation.map((item) => {
                const active =
                  item.href === "/"
                    ? isDashboard
                    : item.href === "/datasets"
                      ? isDatasets
                      : item.href === "/analysis"
                        ? isAnalysis
                        : item.href === "/visualizations"
                          ? isVisualizations
                          : false;

                if (item.disabled) {
                  return (
                    <span
                      key={item.label}
                      className="ih-rail-link disabled"
                      title={`${item.label} â€” Coming soon`}
                      aria-disabled="true"
                    >
                      <span aria-hidden="true">{item.icon}</span>
                    </span>
                  );
                }

                return (
                  <Link
                    key={item.label}
                    className={`ih-rail-link${active ? " active" : ""}`}
                    href={item.href}
                    title={item.label}
                    aria-label={item.label}
                    aria-current={active ? "page" : undefined}
                    onMouseEnter={() => {
                      setHoveredWorkspacePath(item.href);
                      openNavigation();
                    }}
                    onMouseLeave={scheduleClose}
                    onFocus={() => {
                      setHoveredWorkspacePath(item.href);
                      openNavigation();
                    }}
                    onClick={(event) => {
                      if (
                        event.detail !== 0 &&
                        window.matchMedia("(hover: none) and (pointer: coarse)").matches
                      ) {
                        event.preventDefault();
                        setHoveredWorkspacePath(item.href);
                        openNavigation();
                        return;
                      }

                      handleNavigationClick();
                    }}
                  >
                    {item.href === "/visualizations" ? (
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="currentColor"
                      >
                        <rect x="3" y="4" width="8" height="3" rx="1" />
                        <rect x="3" y="10" width="13" height="3" rx="1" />
                        <rect x="3" y="16" width="18" height="3" rx="1" />
                      </svg>
                    ) : (
                      <span aria-hidden="true">{item.icon}</span>
                    )}
                    {item.href === "/datasets" &&
                      datasetCount !== null && (
                        <span className="ih-rail-count">{datasetCount}</span>
                      )}
                  </Link>
                );
              })}
            </nav>

            <div className="ih-rail-bottom">
              <button
                type="button"
                className="ih-rail-control"
                onClick={togglePin}
                aria-label={
                  navigationPinned
                    ? "Unpin contextual navigation"
                    : "Pin contextual navigation"
                }
                aria-pressed={navigationPinned}
                title={navigationPinned ? "Unpin navigation" : "Pin navigation"}
              >
                {navigationPinned ? "\u25C9" : "\u25CB"}
              </button>

              <form className="ih-rail-signout-form" action={signOutAction}>
                <button
                  className="ih-rail-signout"
                  type="submit"
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <span aria-hidden="true">{"\u21AA"}</span>
                </button>
              </form>
            </div>
          </aside>

          <aside
            className={`ih-context-panel${navigationOpen || navigationPinned ? " is-visible" : ""}${workspace.items.length === 0 ? " is-empty" : ""}`}
            aria-label={`${workspace.label} navigation`}
            aria-hidden={!navigationOpen && !navigationPinned}

            onFocusCapture={openNavigation}
            onBlurCapture={(event) => {
              if (
                !event.currentTarget.contains(event.relatedTarget as Node | null)
              ) {
                scheduleClose();
              }
            }}
          >
            <div className="ih-context-heading">
              <span className="ih-context-eyebrow">WORKSPACE</span>
              <strong>{workspace.label}</strong>
            </div>

            <nav className="ih-context-navigation">
              {workspace.items.map((item) => {
                const active =
                  item.href === "/"
                    ? isDashboard
                    : item.href === "/datasets"
                      ? isDatasets
                      : item.href === "/analysis"
                        ? isAnalysis
                        : item.href === "/visualizations"
                          ? isVisualizations
                          : false;

                return (
                  <Link
                    key={item.label}
                    className={`ih-context-link${active ? " active" : ""}`}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={handleNavigationClick}
                    tabIndex={navigationOpen || navigationPinned ? 0 : -1}
                  >
                    <span aria-hidden="true">{item.icon}</span>
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="ih-context-footer">
              <div className="ih-context-note">
                <span aria-hidden="true">{"\u2726"}</span>
                <strong>Data intelligence, simplified.</strong>
                <p>Your workspace for understanding data.</p>
              </div>


            </div>
          </aside>
        </>
      )}

      <section className="ih-workspace-main">
        <header className="ih-topbar">
          <div className="ih-topbar-leading">
            {!focusMode && (
              <span className="ih-breadcrumb">
                Workspace <span>/</span> {breadcrumb}
              </span>
            )}

            {focusMode && (
              <span className="ih-focus-label">
                Focus mode <span>/</span> {breadcrumb}
              </span>
            )}
          </div>

          <div className="ih-topbar-actions">
            <button
              type="button"
              className="ih-shell-control"
              onClick={() => setFocusMode((current) => !current)}
              title={focusMode ? "Exit focus mode (Esc)" : "Enter focus mode"}
              aria-label={focusMode ? "Exit focus mode" : "Enter focus mode"}
            >
              <span aria-hidden="true">
                {focusMode ? "\u2922" : "\u26F6"}
              </span>
              <span>{focusMode ? "Exit focus" : "Focus"}</span>
            </button>

            <button
              type="button"
              className="ih-theme-button"
              onClick={cycleTheme}
              title="Change appearance"
              aria-label={`Current appearance: ${theme}. Change appearance.`}
            >
              <span aria-hidden="true">
                {theme === "system"
                  ? "\u25D0"
                  : theme === "light"
                    ? "\u2600"
                    : "\u263E"}
              </span>
              <span>{theme.charAt(0).toUpperCase() + theme.slice(1)}</span>
            </button>

            <div className="ih-workspace-avatar" title="My workspace">
              W
            </div>
          </div>
        </header>

        {children}
      </section>

      {focusMode && (
        <button
          type="button"
          className="ih-focus-exit"
          onClick={exitFocusMode}
          aria-label="Exit focus mode"
          title="Exit focus mode (Esc)"
        >
          {"\u2922"}
        </button>
      )}

      {!focusMode && (
        <button
          type="button"
          className="ih-navigation-dismiss"
          aria-label="Close contextual navigation"
          tabIndex={-1}
          onClick={closeNavigation}
        />
      )}
    </main>
  );
}