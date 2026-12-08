import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'core/config/app_config.dart';
import 'core/theme/app_theme.dart';
import 'features/ai_consultation/providers/consultation_provider.dart';
import 'features/auth/providers/auth_provider.dart';
import 'features/auth/screens/login_screen.dart';
import 'features/dashboard/providers/dashboard_provider.dart';
import 'features/disease_scan/providers/scan_provider.dart';
import 'features/scan_history/providers/history_provider.dart';
import 'features/treatment_guide/providers/treatment_provider.dart';
import 'shared/widgets/adaptive_shell.dart';
import 'shared/widgets/opening_splash_overlay.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await AppConfig.init();
  runApp(const OryzatixApp());
}

class OryzatixApp extends StatelessWidget {
  const OryzatixApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => AuthProvider()),
        ChangeNotifierProvider(create: (_) => DashboardProvider()),
        ChangeNotifierProvider(create: (_) => ScanProvider()),
        ChangeNotifierProvider(create: (_) => HistoryProvider()),
        ChangeNotifierProvider(create: (_) => TreatmentProvider()),
        ChangeNotifierProvider(create: (_) => ConsultationProvider()),
      ],
      child: MaterialApp(
        title: 'ORYZATIX — Rice Disease Detection System',
        debugShowCheckedModeBanner: false,
        theme: AppTheme.lightTheme,
        home: const AuthGate(),
      ),
    );
  }
}

class AuthGate extends StatefulWidget {
  const AuthGate({super.key});

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  bool _showOpening = true;

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();

    final Widget screen;
    if (auth.isCheckingAuth) {
      screen = const Scaffold(
        backgroundColor: Color(0xFFF4F7EE),
        body: SizedBox.shrink(),
      );
    } else if (!auth.canEnterApp) {
      screen = const LoginScreen();
    } else {
      screen = const AdaptiveShell();
    }

    if (!_showOpening) {
      return screen;
    }

    return Stack(
      fit: StackFit.expand,
      children: [
        screen,
        OpeningSplashOverlay(
          holdUntilReady: auth.isCheckingAuth,
          onFinished: () {
            if (mounted) {
              setState(() => _showOpening = false);
            }
          },
        ),
      ],
    );
  }
}
