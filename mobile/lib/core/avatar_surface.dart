import 'package:flutter/painting.dart';

import 'avatar_svg_path.dart';

/// Reflections in local body coordinates, shared by vector packs and the
/// bundled illustrations. Paths are parsed once, outside the animation loop.
class _Reflection {
  _Reflection(this.d, this.color, [this.width = 0]);
  final String d;
  final Color color;
  final double width;
  late final path = avatarSvgPath(d);
  late final paint = Paint()
    ..color = color
    ..style = width == 0 ? PaintingStyle.fill : PaintingStyle.stroke
    ..strokeWidth = width;
  late final svg =
      '<path d="$d" '
      '${width == 0 ? 'fill="$hex"' : 'fill="none" stroke="$hex" stroke-width="$width"'} '
      'opacity="${color.a}"/>';
  String get hex =>
      '#${(color.toARGB32() & 0xffffff).toRadixString(16).padLeft(6, '0')}';
}

final _coatings = {
  'chrome': [
    _Reflection('M0 36Q39 54 100 22V41Q46 69 0 49Z', const Color(0xe0fbfdff)),
    _Reflection('M0 49Q50 69 100 41V50Q52 76 0 57Z', const Color(0xb80c1528)),
    _Reflection('M10 78Q51 98 96 66Q63 108 10 85Z', const Color(0xb2c7eafa)),
  ],
  'crystal': [
    _Reflection('M0 0H68L35 23L8 58Z', const Color(0x78ffffff)),
    _Reflection('M68 0L90 26L35 23Z', const Color(0xabd8f8ff)),
    _Reflection('M0 100L8 58L35 23L31 72Z', const Color(0x4f172c55)),
    _Reflection('M31 72L90 26L70 81Z', const Color(0x4ac8f6ff)),
    _Reflection('M90 26L100 0V100L70 81Z', const Color(0x5c0c193a)),
    _Reflection('M0 100L31 72L70 81L100 100Z', const Color(0x75e8fdff)),
  ],
  'enamel': [
    _Reflection(
      'M8 27Q20 3 50 5Q65 5 59 12Q56 16 43 15Q22 14 13 29Q7 36 8 27Z',
      const Color(0xdeffffff),
    ),
    _Reflection(
      'M73 86Q87 80 93 64Q92 82 80 90Q68 96 73 86Z',
      const Color(0x8affe6ce),
    ),
  ],
  'obsidian': [
    _Reflection('M0 0H100L70 13L28 19L0 52Z', const Color(0x87d4ceef)),
    _Reflection('M0 45L28 19L13 61L0 80Z', const Color(0x47b7cade)),
    _Reflection('M100 27L88 82L41 100L73 77Z', const Color(0x52a396cf)),
    _Reflection('M89 80L100 45V100H46Z', const Color(0xc9040913)),
  ],
  'satin': [
    _Reflection(
      'M-8 78Q24 64 40 41Q58 15 104 12Q64 27 47 50Q30 72 -8 88Z',
      const Color(0x54fff8df),
    ),
    _Reflection(
      'M-6 84Q28 69 44 46Q65 18 105 14',
      const Color(0x91fff6e7),
      1.3,
    ),
    _Reflection('M-4 92Q32 78 53 54Q70 35 105 24', const Color(0x33362037), 2),
  ],
  'holographic': [
    _Reflection(
      'M-6 50Q21 12 62 7T104 -7V4Q59 10 36 26Q17 39 -6 68Z',
      const Color(0x9c9affef),
    ),
    _Reflection(
      'M6 106Q25 63 72 48Q91 42 105 24Q95 46 74 57Q42 72 26 106Z',
      const Color(0x99ffbdf8),
    ),
    _Reflection(
      'M63 102Q74 84 106 61V76Q87 86 80 102Z',
      const Color(0xb0cbffbb),
    ),
  ],
};

class AvatarSurface extends RadialGradient {
  const AvatarSurface(
    this.material, {
    required super.colors,
    required super.stops,
  }) : super(center: const Alignment(-.34, -.44), radius: .76);

  final String material;

  void paintReflections(Canvas canvas, Path body) {
    final b = body.getBounds();
    canvas.save();
    canvas.clipPath(body);
    canvas.translate(b.left, b.top);
    canvas.scale(b.width / 100, b.height / 100);
    for (final coat in _coatings[material]!) {
      canvas.drawPath(coat.path, coat.paint);
    }
    canvas.restore();
  }

  /// The exporter emits literal path, circle and rect body fills in viewBox
  /// coordinates. Preserve the stacking order of eyes, ears and face details.
  String decorateSvg(String svg, String originalHex) {
    final body = RegExp(
      '<(path|circle|rect) ([^>]*fill="#$originalHex"[^>]*)></\\1>',
    );
    var index = 0;
    final reflection = _coatings[material]!.map((c) => c.svg).join();
    return svg.replaceAllMapped(body, (match) {
      final attrs = {
        for (final a in RegExp(r'([\w-]+)="([^"]*)"').allMatches(match[2]!))
          a[1]!: a[2]!,
      };
      double n(String key) => double.parse(attrs[key]!);
      final tag = match[1]!;
      final b = switch (tag) {
        'path' => avatarSvgPath(attrs['d']!).getBounds(),
        'circle' => Rect.fromCircle(
          center: Offset(n('cx'), n('cy')),
          radius: n('r'),
        ),
        _ => Rect.fromLTWH(n('x'), n('y'), n('width'), n('height')),
      };
      final id = 'surface-${index++}';
      final clip = match[0]!.replaceFirst(
        'fill="#$originalHex"',
        'fill="black"',
      );
      return '${match[0]}<defs><clipPath id="$id">$clip</clipPath></defs>'
          '<g clip-path="url(#$id)"><g transform="translate(${b.left} ${b.top}) scale(${b.width / 100} ${b.height / 100})">$reflection</g></g>';
    });
  }
}
