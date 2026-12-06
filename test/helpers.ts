import * as proxyquire from "proxyquire";
import * as obsidianMocks from "../mock-obsidian";

/**
 * Loads the plugin modules with the `obsidian` API mocked out, mirroring the
 * approach used by `benchmark.ts`.
 *
 * `proxyquire.noCallThru()` makes sure any import that is not explicitly
 * stubbed here fails loudly instead of silently loading the real module.
 */
const proxyquireNonStrict = proxyquire.noCallThru();

export interface LoadedModules {
  Logger: typeof import("../src/logger").default;
  MetadataStore: typeof import("../src/metadata-store").default;
  EventsListener: typeof import("../src/events-listener").default;
  GithubClient: typeof import("../src/github/client").default;
  SyncManager: typeof import("../src/sync-manager").default;
  Utils: typeof import("../src/utils");
  Settings: typeof import("../src/settings/settings");
}

/**
 * Loads every module involved in the sync flow, wired together so that their
 * relative imports point at the same mocked instances.
 */
export function loadModules(): LoadedModules {
  const LoggerModule = proxyquireNonStrict("../src/logger", {
    obsidian: obsidianMocks,
  });

  const SettingsModule = proxyquireNonStrict("../src/settings/settings", {});

  const MetadataStoreModule = proxyquireNonStrict("../src/metadata-store", {
    obsidian: obsidianMocks,
  });

  const EventsListenerModule = proxyquireNonStrict("../src/events-listener", {
    obsidian: obsidianMocks,
    "./metadata-store": MetadataStoreModule,
    "./logger": LoggerModule,
    "./settings/settings": SettingsModule,
  });

  const UtilsModule = proxyquireNonStrict("../src/utils", {
    obsidian: obsidianMocks,
  });

  const GithubClientModule = proxyquireNonStrict("../src/github/client", {
    obsidian: obsidianMocks,
    "src/utils": UtilsModule,
    "src/logger": LoggerModule,
    "src/settings/settings": SettingsModule,
  });

  const SyncManagerModule = proxyquireNonStrict("../src/sync-manager", {
    obsidian: obsidianMocks,
    "./metadata-store": MetadataStoreModule,
    "./events-listener": EventsListenerModule,
    "./github/client": GithubClientModule,
    "./utils": UtilsModule,
    "./logger": LoggerModule,
    "./settings/settings": SettingsModule,
  });

  return {
    Logger: LoggerModule.default,
    MetadataStore: MetadataStoreModule.default,
    EventsListener: EventsListenerModule.default,
    GithubClient: GithubClientModule.default,
    SyncManager: SyncManagerModule.default,
    Utils: UtilsModule,
    Settings: SettingsModule,
  };
}