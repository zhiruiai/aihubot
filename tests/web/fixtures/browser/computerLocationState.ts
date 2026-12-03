type ComputerLocationFixture = {
  localConnected: boolean;
  standby: boolean;
  recoveryRequired: boolean;
  paired: boolean;
  managedMac: boolean;
  nativePermission: 'denied' | 'granted';
  surface: string;
};

export function computerLocationState({
  localConnected,
  standby,
  recoveryRequired,
  paired,
  managedMac,
  nativePermission,
  surface,
}: ComputerLocationFixture) {
  return {
    connected: localConnected || paired,
    name: 'Synthetic computer',
    executionLocation: paired
      ? 'remote'
      : localConnected || standby || recoveryRequired
        ? 'server'
        : 'none',
    connectionState: recoveryRequired
      ? 'recoveryRequired'
      : standby && !localConnected
        ? 'standby'
        : undefined,
    mode: paired ? 'remote' : 'local',
    platform: 'test',
    status: recoveryRequired
      ? '原电脑操作清理尚未确认，请维护后重新连接。'
      : localConnected || paired
        ? 'Connected'
        : standby
          ? '需要时自动连接'
          : 'Disconnected',
    surface,
    capabilities: paired
      ? ['macos-accessibility-v1', 'workspace-host-desktop-v1']
      : managedMac
        ? ['macos-accessibility-v1', 'macos-app-launch-v1']
        : [],
    desktop:
      paired || managedMac
        ? {
            kind: 'host',
            available: paired,
            authorized: false,
            accessibilityAvailable: true,
            accessibilityPermission: paired ? 'granted' : nativePermission,
            accessibilityReady: paired || nativePermission === 'granted',
            enabled: false,
            width: 1440,
            height: 900,
            permissions: { screenRecording: 'denied', accessibility: 'granted' },
          }
        : undefined,
    targetRevision: localConnected || paired ? 'synthetic-target' : undefined,
    savedRemote: paired
      ? { name: 'Synthetic paired computer', url: 'https://paired.example.test' }
      : undefined,
  };
}

export function cloudComputerState(configured: boolean, running = false) {
  return {
    configured,
    name: 'Synthetic managed cloud',
    state: configured ? (running ? 'running' : 'paused') : 'unconfigured',
    expiresAt: null,
    observedAt: '2026-11-07T00:00:00Z',
    worker: { connected: running, reconnectRequired: !running },
    canStart: configured && !running,
  };
}
