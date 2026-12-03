import 'package:flutter/material.dart';

import 'avatar_pack_geometry.dart';
import '../core/avatar_surface.dart';

class AvatarPackPainter extends CustomPainter {
  const AvatarPackPainter({
    required this.shape,
    required this.rings,
    required this.color,
    required this.blink,
    required this.gaze,
    this.outlineColor,
    this.eyeColor,
    this.finish,
  });
  final AvatarPackShape shape;
  final AvatarEyeRings rings;
  final Color color;
  final Color? outlineColor, eyeColor;
  final Gradient? finish;
  final double blink;
  final Offset gaze;

  @override
  void paint(Canvas canvas, Size size) {
    final side = size.shortestSide;
    canvas
      ..save()
      ..translate((size.width - side) / 2, (size.height - side) / 2)
      ..scale(side / 100)
      ..drawPath(
        shape.body,
        Paint()
          ..color = color
          ..shader = finish?.createShader(shape.body.getBounds()),
      );
    if (finish case final AvatarSurface material) {
      material.paintReflections(canvas, shape.body);
    }
    final outline = outlineColor;
    if (outline != null) {
      canvas.drawPath(
        shape.body,
        Paint()
          ..color = outline
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.2,
      );
    }
    canvas.clipPath(shape.body);
    final paint = Paint()..color = eyeColor ?? shape.pack.eyeColor;
    for (final ring in displayEyeRings(rings, gaze, blink)) {
      canvas.drawPath(Path()..addPolygon(ring, true), paint);
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(AvatarPackPainter oldDelegate) =>
      oldDelegate.shape != shape ||
      oldDelegate.rings != rings ||
      oldDelegate.color != color ||
      oldDelegate.eyeColor != eyeColor ||
      oldDelegate.finish != finish ||
      oldDelegate.outlineColor != outlineColor ||
      oldDelegate.blink != blink ||
      oldDelegate.gaze != gaze;
}
