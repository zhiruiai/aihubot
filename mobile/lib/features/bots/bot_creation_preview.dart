import '../../core/api.dart';

const _textLimits = {
  'name': 40,
  'role': 80,
  'description': 1000,
  'instructions': 16000,
};
const _shapes = {'orb', 'drop', 'leaf', 'spark', 'gem', 'arch'};
final _color = RegExp(r'^#[0-9a-fA-F]{6}$');

final _skillId = RegExp(r'^[a-z][a-z0-9-]{0,79}$');
typedef _RecommendedSkill = ({String id, String name});

class BotCreationPreview {
  const BotCreationPreview._(this.profile, this._skills, this._skillGap);

  final Json profile;
  final List<_RecommendedSkill> _skills;
  final String? _skillGap;

  String get skillSummary =>
      _skillGap ?? _skills.map((skill) => skill.name).join(' · ');

  Json? starter(String language) => _skills.isEmpty
      ? null
      : {
          'language': language,
          'skillIds': [for (final skill in _skills) skill.id],
        };
}

BotCreationPreview? botCreationPreview(Object? value) {
  if (value is! Json ||
      value['kind'] != 'bot' ||
      value.keys.any(
        (k) => !{'kind', 'profile', 'skills', 'skillGap'}.contains(k),
      )) {
    return null;
  }
  final gap = value['skillGap'];
  if (value.containsKey('skillGap') &&
      (value.containsKey('skills') ||
          gap is! String ||
          gap.trim().isEmpty ||
          gap.length > 360)) {
    return null;
  }
  final recommended = <_RecommendedSkill>[];
  final skills = value['skills'];
  if (value.containsKey('skills')) {
    if (skills is! List || skills.length > 6) return null;
    final ids = <String>{};
    for (final skill in skills) {
      if (skill is! Json || skill.length != 2) return null;
      final id = skill['id'];
      final name = skill['name'];
      if (id is! String ||
          !_skillId.hasMatch(id) ||
          !ids.add(id) ||
          name is! String ||
          name.trim().isEmpty ||
          name.length > 160) {
        return null;
      }
      recommended.add((id: id, name: name));
    }
  }
  final profile = value['profile'];
  if (profile is! Json ||
      profile.length != 7 ||
      !profile.containsKey('avatarImageId') ||
      profile['avatarImageId'] != null ||
      !_shapes.contains(profile['avatar'])) {
    return null;
  }
  final color = profile['color'];
  if (color is! String || color.length != 7 || !_color.hasMatch(color)) {
    return null;
  }
  final result = <String, dynamic>{};
  for (final entry in _textLimits.entries) {
    final text = profile[entry.key];
    if (text is! String ||
        text.length > entry.value ||
        text.contains('\x00') ||
        ((entry.key == 'name' || entry.key == 'role') && text.trim().isEmpty)) {
      return null;
    }
    result[entry.key] = text.trim();
  }
  return BotCreationPreview._(
    {
      ...result,
      'avatar': profile['avatar'],
      'color': color.toLowerCase(),
      'avatarImageId': null,
    },
    recommended,
    gap as String?,
  );
}
