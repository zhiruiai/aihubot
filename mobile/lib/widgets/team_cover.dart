import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';

final _covers = _loadCovers();

Future<Map<String, String>> _loadCovers() async {
  final source = await rootBundle.loadString('assets/avatars/team-covers.json');
  final catalog = jsonDecode(source) as Map<String, dynamic>;
  return catalog.map((id, cover) {
    final elements = (cover['elements'] as List).join();
    final svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
        '<rect width="64" height="64" fill="${cover['background']}"/>'
        '$elements</svg>';
    return MapEntry(id, svg);
  });
}

class TeamCover extends StatelessWidget {
  const TeamCover({
    required this.id,
    required this.size,
    this.fallback = const Icon(Icons.groups_outlined),
    super.key,
  });

  static String? forConversation(Map<String, dynamic>? chat) {
    final id = chat?['teamBrief']?['starterTemplateId'];
    return id is String && chat?['hasOtherPeople'] != true ? id : null;
  }

  final String id;
  final double size;
  final Widget fallback;

  @override
  Widget build(BuildContext context) {
    return SizedBox.square(
      dimension: size,
      child: FutureBuilder<Map<String, String>>(
        future: _covers,
        builder: (context, snapshot) {
          final svg = snapshot.data?[id];
          if (svg == null) return fallback;
          return ClipRRect(
            borderRadius: BorderRadius.circular(size * .22),
            child: SvgPicture.string(svg, excludeFromSemantics: true),
          );
        },
      ),
    );
  }
}
