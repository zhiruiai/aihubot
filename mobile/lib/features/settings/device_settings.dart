import 'package:flutter/material.dart';

import '../../core/app_session.dart';
import '../../core/avatar_preferences.dart';
import '../../core/workspace_controller.dart';
import '../../l10n/strings.dart';
import '../../widgets/common.dart';
import '../../widgets/avatar_finish_fields.dart';
import '../auth/server_screen.dart';
import 'account_settings.dart';
import 'avatar_theme_generator.dart';
import 'avatar_theme_picker.dart';
import 'avatar_theme_sync_controls.dart';

class DeviceSettings extends StatefulWidget {
  const DeviceSettings({super.key, required this.session, this.scope});
  final AppSession session;
  final WorkspaceController? scope;

  @override
  State<DeviceSettings> createState() => _DeviceSettingsState();
}

enum _Page { general, avatars, account }

class _DeviceSettingsState extends State<DeviceSettings> {
  _Page page = _Page.general;
  AppSession get session => widget.session;
  WorkspaceController? get scope => widget.scope;

  Future<void> _designAvatar(
    BuildContext context,
    WorkspaceController active,
  ) async {
    if (!active.active || !active.owner) return;
    final proposal = await showDialog<GeneratedAvatarTheme>(
      context: context,
      barrierDismissible: false,
      builder: (_) => AvatarThemeGenerator(scope: active),
    );
    if (context.mounted && active.active && active.owner && proposal != null) {
      await session.preferences(customAvatar: proposal);
    }
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: Listenable.merge([session, scope]),
    builder: (context, _) => Scaffold(
      appBar: AppBar(
        title: Text(context.tr('settings')),
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(56),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
            child: SegmentedButton<_Page>(
              showSelectedIcon: false,
              expandedInsets: EdgeInsets.zero,
              segments: [
                ButtonSegment(
                  value: _Page.general,
                  label: Text(context.tr('settingsGeneral')),
                ),
                ButtonSegment(
                  value: _Page.avatars,
                  label: Text(context.tr('settingsBotAppearance')),
                ),
                ButtonSegment(
                  value: _Page.account,
                  label: Text(context.tr('account')),
                ),
              ],
              selected: {page},
              onSelectionChanged: (v) => setState(() => page = v.single),
            ),
          ),
        ),
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 704),
          child: ListView(
            key: PageStorageKey(page),
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
            children: switch (page) {
              _Page.general => [
                DropdownButtonFormField<ThemeMode>(
                  initialValue: session.theme,
                  decoration: InputDecoration(
                    labelText: context.tr('appearance'),
                  ),
                  items: ThemeMode.values
                      .map(
                        (v) => DropdownMenuItem(
                          value: v,
                          child: Text(context.tr(v.name)),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) session.preferences(mode: v);
                  },
                ),
                const SizedBox(height: 16),
                DropdownButtonFormField<String>(
                  initialValue: session.locale.languageCode,
                  decoration: InputDecoration(
                    labelText: context.tr('language'),
                  ),
                  items: const [
                    DropdownMenuItem(value: 'zh', child: Text('中文')),
                    DropdownMenuItem(value: 'en', child: Text('English')),
                  ],
                  onChanged: (v) {
                    if (v != null) session.preferences(language: Locale(v));
                  },
                ),
                const SizedBox(height: 16),
              ],
              _Page.avatars => [
                AvatarThemePicker(
                  selected: session.avatarTheme,
                  previewBodyColor: session.avatarSelection.finish.bodyColor,
                  finishFields: AvatarFinishFields(
                    defaults: true,
                    finish: session.avatarSelection.finish,
                    enabled: !session.avatarSync.writing,
                    onChanged: (next) => session.preferences(finish: next),
                  ),
                  generated: session.customAvatarTheme,
                  generatedSelected: session.useCustomAvatarTheme,
                  onChanged: session.avatarSync.writing
                      ? null
                      : (family) => session.preferences(avatars: family),
                  onSelectGenerated: session.avatarSync.writing
                      ? null
                      : () => session.preferences(useCustomAvatar: true),
                ),
                if (scope case final WorkspaceController active
                    when active.active && active.owner) ...[
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    onPressed:
                        active.data?['settings']?['configured'] == true &&
                            !session.avatarSync.writing
                        ? () => _designAvatar(context, active)
                        : null,
                    icon: const Icon(Icons.auto_awesome_outlined),
                    label: Text(context.tr('avatarThemeDesign')),
                  ),
                  if (active.data?['settings']?['configured'] != true)
                    Text(context.tr('modelMissing')),
                ],
                if (scope case final WorkspaceController active
                    when active.active) ...[
                  const SizedBox(height: 12),
                  AvatarThemeSyncControls(scope: active),
                ],
                const SizedBox(height: 12),
                Text(
                  context.tr(
                    scope?.active == true
                        ? 'avatarThemeDeviceOnly'
                        : 'deviceOnly',
                  ),
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
              _Page.account => [
                if (session.user != null)
                  Card(
                    child: ListTile(
                      title: Text(
                        session.user?['localOnly'] == true
                            ? context.tr('localWorkspace')
                            : session.user!['name'] as String? ?? '',
                      ),
                      subtitle: session.user?['localOnly'] == true
                          ? null
                          : Text(session.user!['email'] as String? ?? ''),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => Navigator.push(
                        context,
                        MaterialPageRoute<void>(
                          builder: (_) => AccountSettings(session: session),
                        ),
                      ),
                    ),
                  ),
                const SizedBox(height: 24),
                Card(
                  child: ListTile(
                    title: Text(context.tr('server')),
                    subtitle: Text(session.api.server?.origin ?? ''),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => Navigator.push(
                      context,
                      MaterialPageRoute<void>(
                        builder: (_) =>
                            ServerScreen(session: session, canClose: true),
                      ),
                    ),
                  ),
                ),
                if (session.error != null) Notice(session.error!),
                if (session.user != null && session.user?['localOnly'] != true)
                  Padding(
                    padding: const EdgeInsets.only(top: 20),
                    child: OutlinedButton.icon(
                      onPressed: session.busy
                          ? null
                          : () async {
                              if (await confirm(context, 'signOutConfirm')) {
                                await session.signOut();
                              }
                            },
                      icon: const Icon(Icons.logout),
                      label: Text(context.tr('signOut')),
                    ),
                  ),
              ],
            },
          ),
        ),
      ),
    ),
  );
}
