import 'package:flutter/material.dart';

import '../../core/workspace_controller.dart';
import '../../l10n/strings.dart';
import '../apps/connections_list.dart';
import '../bots/memory_import_screen.dart';
import '../usage/usage_screen.dart';
import '../updates/updates_screen.dart';
import 'device_settings.dart';
import 'model_settings.dart';
import 'team_settings.dart';
import 'team_skill_policy_screen.dart';
import 'primary_settings.dart';
import 'time_zone_settings.dart';

class WorkspaceSettings extends StatelessWidget {
  const WorkspaceSettings({super.key, required this.scope});
  final WorkspaceController scope;
  @override
  Widget build(BuildContext context) {
    final team = scope.session.workspace?['kind'] == 'team';
    final personal = scope.session.workspace?['kind'] == 'personal';
    void open(Widget page) =>
        Navigator.push<void>(context, MaterialPageRoute(builder: (_) => page));
    Widget item(
      String key,
      IconData icon,
      VoidCallback onTap, {
      String? detail,
    }) => ListTile(
      dense: true,
      visualDensity: VisualDensity.standard,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14),
      leading: Icon(icon, size: 20),
      title: Text(context.tr(key)),
      subtitle: detail == null || detail.isEmpty ? null : Text(detail),
      trailing: const Icon(Icons.chevron_right, size: 17),
      onTap: onTap,
    );
    Widget section(String label, List<Widget> rows) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(4, 12, 4, 6),
          child: Text(
            context.tr(label),
            style: Theme.of(context).textTheme.titleSmall,
          ),
        ),
        Card(
          margin: EdgeInsets.zero,
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              for (final (i, row) in rows.indexed) ...[
                if (i > 0) const Divider(height: 1, thickness: 0, indent: 48),
                row,
              ],
            ],
          ),
        ),
      ],
    );
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 704),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
          children: [
            section('settingsGeneral', [
              item(
                'appearance',
                Icons.palette_outlined,
                () =>
                    open(DeviceSettings(session: scope.session, scope: scope)),
              ),
              item(
                'timeZone',
                Icons.schedule,
                () => open(TimeZoneSettings(scope: scope)),
                detail:
                    scope.data?['workspaceTimeZone']?['timeZone'] as String?,
              ),
              item(
                'mobileUpdatesTitle',
                Icons.system_update_outlined,
                () => open(UpdatesScreen(scope: scope)),
              ),
            ]),
            section('settingsBotTools', [
              item(
                'model',
                Icons.tune,
                () => open(ModelSettings(scope: scope)),
                detail: context.tr(
                  scope.data?['settings']?['configured'] == true
                      ? 'modelConfigured'
                      : 'modelMissing',
                ),
              ),
              if (personal)
                item(
                  'primaryBot',
                  Icons.star_outline,
                  () => open(PrimarySettings(scope: scope)),
                ),
              item(
                'mobileAppsTitle',
                Icons.extension_outlined,
                () => open(ConnectionsList(scope: scope)),
              ),
              if (personal && scope.owner)
                item(
                  'mobileKnowledgeImport',
                  Icons.psychology_outlined,
                  () => open(MemoryImportScreen(scope: scope)),
                ),
            ]),
            section('settingsWorkspaceSection', [
              if (team)
                item(
                  'members',
                  Icons.people_outline,
                  () => open(TeamSettings(scope: scope)),
                ),
              if (team && scope.owner)
                item('mobileTeamSkillPolicyTitle', Icons.rule_outlined, () {
                  if (scope.active && scope.owner) {
                    open(TeamSkillPolicyScreen(scope: scope));
                  }
                }),
              item(
                'mobileWorkspaceUsageTitle',
                Icons.bar_chart,
                () => open(UsageScreen(scope: scope)),
              ),
              item(
                'chooseWorkspace',
                Icons.space_dashboard_outlined,
                () => scope.session.selectWorkspace(null),
              ),
            ]),
          ],
        ),
      ),
    );
  }
}
