<!DOCTYPE html>
<html lang="en" class="app-booting">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content, maximum-scale=5.0">
<title>ORYZATIX — Rice Leaf Disease Detection Web Application</title>
<meta name="csrf-token" content="{{ csrf_token() }}">
<meta name="theme-color" content="#087443">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Oryzatix">
<meta name="mobile-web-app-capable" content="yes">
<meta name="description" content="Rice leaf disease detection with severity levels pending expert assessment">
<link rel="manifest" href="{{ asset('manifest.json') }}">
<link rel="apple-touch-icon" href="{{ asset('images/logo.png') }}">
<link rel="icon" type="image/png" href="{{ asset('images/logo.png') }}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;500;600;700;800;900&family=Outfit:wght@400;500;600;700;800;900&display=optional" rel="stylesheet">
<link href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="{{ asset('css/rice-detector.css') }}?v={{ substr(hash_file('sha256', public_path('css/rice-detector.css')) ?: '1', 0, 12) }}">
<link rel="stylesheet" href="{{ asset('css/signup-terms.css') }}">
<link rel="stylesheet" href="{{ asset('css/ui-refresh.css') }}?v={{ filemtime(public_path('css/ui-refresh.css')) ?: '1' }}">
<link rel="stylesheet" href="{{ asset('css/auth-panorama.css') }}?v={{ substr(hash_file('sha256', public_path('css/auth-panorama.css')) ?: '1', 0, 12) }}">
<link rel="stylesheet" href="{{ asset('css/opening.css') }}?v={{ substr(hash_file('sha256', public_path('css/opening.css')) ?: '1', 0, 12) }}">
<link rel="stylesheet" href="{{ asset('css/admin-board.css') }}?v={{ substr(hash_file('sha256', public_path('css/admin-board.css')) ?: '1', 0, 12) }}">
<style>
  html.app-booting .web-app-shell {
    opacity: 0;
    visibility: hidden;
  }
  .web-app-shell {
    opacity: 1;
    transition: opacity 120ms ease-out;
  }
  @media (prefers-reduced-motion: reduce) {
    .web-app-shell { transition: none; }
  }
</style>
<script>
  window.setTimeout(function () {
    document.documentElement.classList.remove('app-booting');
  }, 4000);
</script>
<meta name="google-signin-client_id" content="{{ config('services.google.client_id') ?? env('GOOGLE_CLIENT_ID', '') }}">
<script src="https://accounts.google.com/gsi/client" async defer></script>
@php
  $assistantMascotAssetVersion = substr(hash_file('sha256', public_path('images/oryzatix-farm-assistant.png')) ?: '1', 0, 12);
  $currentUserData = null;
  $tokenParam = request()->query('auth_token') ?: session('auth_token');
  $u = null;

  if (Auth::check()) {
      $u = Auth::user();
  } elseif ($tokenParam) {
      try {
          $accessToken = \Laravel\Sanctum\PersonalAccessToken::findToken($tokenParam);
          if ($accessToken && $accessToken->tokenable) {
              $u = $accessToken->tokenable;
              Auth::guard('web')->login($u);
          }
      } catch (\Throwable $e) {}
  }

  if ($u) {
      $roleLabel = match($u->role) {
          'farmer' => 'Rice Farmer',
          'agri_worker' => 'Agricultural Extension Worker',
          'admin' => 'Administrator / Researcher',
          default => ucfirst($u->role),
      };
      $avatarUrl = $u->avatar_data
          ? 'data:image/jpeg;base64,' . $u->avatar_data
          : $u->avatar_url;
      $currentUserData = [
          'id' => $u->id,
          'name' => $u->name,
          'email' => $u->email,
          'role' => $u->role,
          'role_label' => $roleLabel,
          'location' => $u->location ?: 'Not specified',
          'avatar' => $u->avatar,
          'avatar_url' => $avatarUrl,
          'created_at' => $u->created_at ? $u->created_at->format('M j, Y') : 'N/A',
      ];
  }

  $initialScreenId = match($currentUserData['role'] ?? null) {
      'admin' => 'admin-dashboard',
      'agri_worker' => 'staff-dashboard',
      'farmer' => 'home',
      default => 'login',
  };
@endphp
<script>
  window.INITIAL_AUTH = {
    user: @json($currentUserData),
    token: @json($tokenParam ?: session('auth_token', null)),
    googleLoginSuccess: @json(session('google_login_success', false) || request()->query('google_login') === '1'),
    assetBase: @json(asset('')),
  };
</script>
</head>
<body>

<div class="ory-intro" id="oryIntro" aria-hidden="true">
  <img class="oi-logo-src" src="{{ asset('images/logo.png') }}" alt="">
  <canvas class="oi-canvas"></canvas>
</div>
<script src="{{ asset('js/opening.js') }}?v={{ substr(hash_file('sha256', public_path('js/opening.js')) ?: '1', 0, 12) }}"></script>

<input type="file" id="fileInput" accept="image/*" style="display:none;">
<input type="hidden" id="chatLanguage" value="tagalog">
<input type="hidden" id="uiLanguage" value="english">

<div data-user-role="{{ $currentUserData['role'] ?? '' }}" class="web-app-shell{{ $currentUserData ? '' : ' auth-mode' }}">

  <!-- ═══════════ DESKTOP NAVIGATION SIDEBAR ═══════════ -->
  <aside class="web-sidebar">
    <div class="sidebar-brand">
      <div class="brand-icon">
        <img src="{{ asset('images/logo.png') }}" alt="Oryzatix Logo" class="brand-logo-img">
      </div>
      <div class="brand-text">
        <h1>ORYZATIX</h1>
        <p data-en="Rice Disease Detection" data-tl="Pagtukoy ng Sakit sa Palay">Rice Disease Detection</p>
      </div>
    </div>

    <nav class="sidebar-menu">
      <!-- FARMER DASHBOARD -->
      <button class="sidebar-nav-btn active" id="sidebarFarmerHomeBtn" data-screen="home" onclick="showScreen('home');">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
        <span data-en="Dashboard" data-tl="Dashboard">Dashboard</span>
      </button>

      <!-- ADMIN DASHBOARD (Top Primary Dashboard for Admin) -->
      <button class="sidebar-nav-btn" id="sidebarAdminHomeBtn" data-screen="admin-dashboard" onclick="showScreen('admin-dashboard');" style="display: none;">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        <span data-en="Dashboard" data-tl="Dashboard">Dashboard</span>
      </button>

      <!-- STAFF / EXTENSION WORKER DASHBOARD (Top Primary Dashboard for Staff) -->
      <button class="sidebar-nav-btn" id="sidebarStaffHomeBtn" data-screen="staff-dashboard" onclick="showScreen('staff-dashboard');" style="display: none;">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
        <span data-en="Staff Dashboard" data-tl="Staff Dashboard">Staff Dashboard</span>
      </button>

      <button class="sidebar-nav-btn" data-screen="scan" onclick="showScreen('scan');">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
        <span data-en="Disease Scan" data-tl="Pag-scan ng Sakit">Disease Scan</span>
      </button>

      <button class="sidebar-nav-btn" data-screen="history" onclick="showScreen('history');">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        <span data-en="Scan History" data-tl="Kasaysayan ng Scan">Scan History</span>
      </button>

      <button class="sidebar-nav-btn" data-screen="consultation" onclick="showScreen('consultation');">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        <span data-en="AI Consultation" data-tl="AI Konsulta">AI Consultation</span>
      </button>

      <button class="sidebar-nav-btn" data-screen="treatment" onclick="showScreen('treatment');">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
        <span data-en="Treatment Guide" data-tl="Gabay sa Gamutan">Treatment Guide</span>
      </button>

      <button class="sidebar-nav-btn" id="sidebarStaffDirectoryBtn" data-screen="staff-directory" onclick="showScreen('staff-directory');" style="display: none;">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 16.9v2.1M19 11a3 3 0 0 1 0 6"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/></svg>
        <span data-en="Extension Staff" data-tl="Extension Staff">Extension Staff</span>
      </button>

      <!-- ADMIN ONLY SECTION -->
      <div id="sidebarAdminGroup" style="display: none; display: contents;">
        <button class="sidebar-nav-btn" data-screen="admin-users" onclick="showScreen('admin-users');">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          <span data-en="Users" data-tl="Mga Account">Users</span>
        </button>

        <button class="sidebar-nav-btn" data-screen="admin-diseases" onclick="showScreen('admin-diseases'); loadAdminDiseases();">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          <span data-en="Disease Info" data-tl="Impormasyon ng Sakit">Disease Info</span>
        </button>

        <button class="sidebar-nav-btn" data-screen="admin-scans-logs" onclick="showScreen('admin-scans-logs'); loadAdminScansLogs();">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          <span data-en="Records" data-tl="Mga Tala">Records</span>
        </button>

        <button class="sidebar-nav-btn" data-screen="admin-reports" onclick="showScreen('admin-reports'); loadAdminReports();">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
          <span data-en="Reports" data-tl="Mga Ulat">Reports</span>
        </button>

      </div>
    </nav>
  </aside>

  <!-- ═══════════ MOBILE SLIDE-OVER DRAWER NAVIGATION ═══════════ -->
  <div class="mobile-drawer-overlay" id="mobileDrawerOverlay" onclick="closeMobileDrawer()"></div>
  <aside class="mobile-drawer" id="mobileDrawer">
    <div class="drawer-header">
      <div class="sidebar-brand">
        <div class="brand-icon">
          <img src="{{ asset('images/logo.png') }}" alt="Oryzatix Logo" class="brand-logo-img">
        </div>
        <div class="brand-text">
          <h1>ORYZATIX</h1>
          <p data-en="Rice Disease Detection" data-tl="Pagtukoy ng Sakit sa Palay">Rice Disease Detection</p>
        </div>
      </div>
      <button class="drawer-close-btn" onclick="closeMobileDrawer()" title="Close Menu">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>

    <nav class="drawer-menu sidebar-menu">
      <!-- FARMER DASHBOARD -->
      <button class="sidebar-nav-btn active" id="drawerFarmerHomeBtn" data-screen="home" onclick="showScreen('home'); closeMobileDrawer();">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
        <span data-en="Dashboard" data-tl="Dashboard">Dashboard</span>
      </button>

      <!-- ADMIN DASHBOARD -->
      <button class="sidebar-nav-btn" id="drawerAdminHomeBtn" data-screen="admin-dashboard" onclick="showScreen('admin-dashboard'); closeMobileDrawer();" style="display: none;">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        <span data-en="Dashboard" data-tl="Dashboard">Dashboard</span>
      </button>

      <!-- STAFF DASHBOARD -->
      <button class="sidebar-nav-btn" id="drawerStaffHomeBtn" data-screen="staff-dashboard" onclick="showScreen('staff-dashboard'); closeMobileDrawer();" style="display: none;">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
        <span data-en="Staff Dashboard" data-tl="Staff Dashboard">Staff Dashboard</span>
      </button>

      <button class="sidebar-nav-btn" data-screen="scan" onclick="showScreen('scan'); closeMobileDrawer();">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
        <span data-en="Disease Scan" data-tl="Pag-scan ng Sakit">Disease Scan</span>
      </button>

      <button class="sidebar-nav-btn" data-screen="history" onclick="showScreen('history'); closeMobileDrawer();">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        <span data-en="Scan History" data-tl="Kasaysayan ng Scan">Scan History</span>
      </button>

      <button class="sidebar-nav-btn" data-screen="consultation" onclick="showScreen('consultation'); closeMobileDrawer();">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        <span data-en="AI Consultation" data-tl="AI Konsulta">AI Consultation</span>
      </button>

      <button class="sidebar-nav-btn" data-screen="treatment" onclick="showScreen('treatment'); closeMobileDrawer();">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
        <span data-en="Treatment Guide" data-tl="Gabay sa Gamutan">Treatment Guide</span>
      </button>

      <button class="sidebar-nav-btn" id="drawerStaffDirectoryBtn" data-screen="staff-directory" onclick="showScreen('staff-directory'); closeMobileDrawer();" style="display: none;">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 16.9v2.1M19 11a3 3 0 0 1 0 6"/><path d="M16 3.1a4 4 0 0 1 0 7.8"/></svg>
        <span data-en="Extension Staff" data-tl="Extension Staff">Extension Staff</span>
      </button>

      <button class="sidebar-nav-btn" id="drawerInstallBtn" onclick="triggerPwaInstall(); closeMobileDrawer();" style="display: none;">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        <span>Install App</span>
      </button>

      <!-- ADMIN ONLY SECTION -->
      <div id="drawerAdminGroup" style="display: none; display: contents;">
        <button class="sidebar-nav-btn" data-screen="admin-users" onclick="showScreen('admin-users'); closeMobileDrawer();">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          <span data-en="Users" data-tl="Mga Account">Users</span>
        </button>

        <button class="sidebar-nav-btn" data-screen="admin-diseases" onclick="showScreen('admin-diseases'); loadAdminDiseases(); closeMobileDrawer();">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          <span data-en="Disease Info" data-tl="Impormasyon ng Sakit">Disease Info</span>
        </button>

        <button class="sidebar-nav-btn" data-screen="admin-scans-logs" onclick="showScreen('admin-scans-logs'); loadAdminScansLogs(); closeMobileDrawer();">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          <span data-en="Records" data-tl="Mga Tala">Records</span>
        </button>

        <button class="sidebar-nav-btn" data-screen="admin-reports" onclick="showScreen('admin-reports'); loadAdminReports(); closeMobileDrawer();">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
          <span data-en="Reports" data-tl="Mga Ulat">Reports</span>
        </button>

      </div>
    </nav>
  </aside>

  <!-- ═══════════ MAIN WORKSPACE CONTAINER ═══════════ -->
  <main class="web-main-workspace" data-field-src="{{ asset('images/auth-bg.jpg') }}?v=3">

    <!-- Desktop / Mobile Responsive Topbar -->
    <header class="web-topbar">
      <div style="display: flex; align-items: center; gap: 8px;">
        <button type="button" class="mobile-menu-toggle-btn" onclick="toggleMobileDrawer()" title="Open Navigation Menu">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>
        <h2 class="topbar-title" id="webPageTitle" data-en="Dashboard" data-tl="Dashboard">Dashboard</h2>
      </div>
      <div class="topbar-actions">
        <!-- Live Real-Time Date & Time Clock Widget -->
        <div class="topbar-datetime-widget" id="topbarDatetimeWidget" title="Current Real-Time Date & Time">
          <div class="topbar-datetime-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          </div>
          <div class="topbar-datetime-text">
            <span class="topbar-date" id="topbarLiveDate">--</span>
            <span class="topbar-datetime-divider">&bull;</span>
            <span class="topbar-time" id="topbarLiveTime">--:--:-- --</span>
          </div>
        </div>

        <!-- Dynamic In-App PWA Install Button -->
        <button type="button" class="topbar-action-pill-btn pwa-install-btn" id="btnInstallAppTopbar" onclick="triggerPwaInstall()" style="display: none;" title="Install Oryzatix App">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span class="btn-text-desktop">Install App</span>
        </button>

        <button class="topbar-notif-btn" id="topbarNotificationsButton" onclick="openNotifications()" title="Notifications" aria-label="Open notifications" aria-haspopup="dialog" aria-controls="modalNotifications">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
          <span class="notif-dot" id="topbarNotificationDot" aria-hidden="true" style="display:none;"></span>
        </button>

        <!-- Topbar User Profile & Settings Dropdown Trigger -->
        <div class="topbar-user-menu-wrap" id="topbarUserMenuWrap">
          <button type="button" class="topbar-user-btn" id="topbarUserBtn" onclick="toggleTopbarUserDropdown(event)" aria-haspopup="true" aria-expanded="false" title="Account & Settings">
            <div class="topbar-user-avatar" id="topbarUserAvatar">
              <span id="topbarUserAvatarInitials">MJ</span>
              <img id="topbarUserAvatarImg" src="" alt="User Avatar" style="display: none;">
            </div>
            <div class="topbar-user-meta">
              <span class="topbar-user-name" id="topbarUserName">Mang Juan</span>
              <span class="topbar-user-role" id="topbarUserRole" data-en="Rice Farmer" data-tl="Magsasaka ng Palay">Rice Farmer</span>
            </div>
            <svg class="topbar-user-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>

          <!-- Filtered Settings & Profile Dropdown Panel -->
          <div class="topbar-user-dropdown" id="topbarUserDropdown" style="display: none;">
            <div class="dropdown-user-header">
              <div class="dropdown-avatar-wrap">
                <div class="dropdown-avatar" id="dropdownAvatar">MJ</div>
                <button type="button" class="dropdown-avatar-edit" onclick="openModal('modalEditProfile'); toggleTopbarUserDropdown();" title="Change Photo">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
                </button>
              </div>
              <div class="dropdown-user-info">
                <h4 id="dropdownUserName">Mang Juan</h4>
                <p id="dropdownUserEmail">user@oryzatix.ph</p>
                <span class="dropdown-role-badge" id="dropdownUserRoleBadge">Rice Farmer</span>
                <div class="dropdown-location" id="dropdownUserLocation">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                  <span id="dropdownLocationText">Roxas, Oriental Mindoro</span>
                </div>
              </div>
            </div>

            <div class="dropdown-divider"></div>

            <div class="dropdown-menu-list">
              <button type="button" class="dropdown-item" onclick="openModal('modalEditProfile'); toggleTopbarUserDropdown();">
                <div class="item-icon green"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>
                <div class="item-text">
                  <span class="item-title" data-en="Edit Profile & Password" data-tl="I-edit ang Profile at Password">Edit Profile & Password</span>
                  <span class="item-desc" data-en="Photo, display name, location & security" data-tl="Larawan, pangalan, lokasyon at seguridad">Photo, display name, location & security</span>
                </div>
              </button>

              <button type="button" class="dropdown-item" onclick="showScreen('profile'); toggleTopbarUserDropdown();">
                <div class="item-icon teal"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></div>
                <div class="item-text">
                  <span class="item-title" data-en="Account & App Settings" data-tl="Mga Setting ng Account">Account & App Settings</span>
                  <span class="item-desc" data-en="View all profile details & preferences" data-tl="Tingnan ang lahat ng detalye ng profile">View all profile details & preferences</span>
                </div>
              </button>

              <button type="button" class="dropdown-item" onclick="openModal('modalDiseaseLibrary'); toggleTopbarUserDropdown();">
                <div class="item-icon blue"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></div>
                <div class="item-text">
                  <span class="item-title" data-en="Disease Library" data-tl="Aklatan ng Sakit">Disease Reference Library</span>
                  <span class="item-desc" data-en="Symptom guides & diagnostic aids" data-tl="Mga gabay sa sintomas">Symptom guides & diagnostic aids</span>
                </div>
              </button>

              <button type="button" class="dropdown-item" onclick="openModal('modalHelpSupport'); toggleTopbarUserDropdown();">
                <div class="item-icon amber"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
                <div class="item-text">
                  <span class="item-title" data-en="Photography Tips" data-tl="Mga Tip sa Litrato">Photography & Lighting Tips</span>
                  <span class="item-desc" data-en="Best practices for AI leaf scans" data-tl="Wastong pag-scan ng dahon">Best practices for AI leaf scans</span>
                </div>
              </button>

              <button type="button" class="dropdown-item" onclick="openModal('modalMobileConnect'); toggleTopbarUserDropdown();">
                <div class="item-icon purple"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg></div>
                <div class="item-text">
                  <span class="item-title">Mobile Phone Connect (Wi-Fi)</span>
                  <span class="item-desc">Scan QR code to open & install on phone</span>
                </div>
              </button>

              <button type="button" class="dropdown-item" id="dropdownInstallItem" onclick="triggerPwaInstall(); toggleTopbarUserDropdown();" style="display: none;">
                <div class="item-icon green"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></div>
                <div class="item-text">
                  <span class="item-title">Install Oryzatix App</span>
                  <span class="item-desc">Add to Home Screen as native app</span>
                </div>
              </button>
            </div>

            <div class="dropdown-divider"></div>

            <div class="dropdown-footer">
              <button type="button" class="dropdown-signout-btn" onclick="openModal('modalLogoutConfirm'); toggleTopbarUserDropdown();">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
                <span data-en="Sign Out" data-tl="Mag-sign Out">Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </header>

    <!-- Page Content View Area -->
    <div class="web-page-content">

      <!-- ═══════════ SCREEN 1: LOGIN ═══════════ -->
      <section class="screen{{ $initialScreenId === 'login' ? ' active' : '' }}" id="login">
        <div class="auth-pano-layout">
          <header class="auth-pano-topbar">
            <div class="auth-pano-brand">
              <img src="{{ asset('images/logo.png') }}" alt="Oryzatix Logo" class="auth-app-logo">
              <strong>Oryzatix</strong>
            </div>
            <div class="auth-pano-actions">
              <span class="auth-pano-pill auth-pano-lang-pill">EN / Tagalog</span>
              <button type="button" class="auth-pano-pill auth-pano-guest-pill" id="continueAsGuestBtn" onclick="continueAsGuest()">Try as Guest &rarr;</button>
            </div>
          </header>

          <div class="auth-pano-main">
            <div class="auth-pano-hero">
              <h1>Healthy rice,<br>smarter harvests.</h1>
              <p>Point your camera at a rice leaf for instant disease detection, severity guidance, and bilingual AI support.</p>
              <div class="auth-pano-features" aria-label="Oryzatix highlights">
                <span class="auth-pano-feat-pill">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22c4-4 8-7.5 8-13a8 8 0 1 0-16 0c0 5.5 4 9 8 13z"/><circle cx="12" cy="9" r="2.5"/></svg>
                  6 Rice Conditions
                </span>
                <span class="auth-pano-feat-pill">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/></svg>
                  PhilRice Guides
                </span>
                <span class="auth-pano-feat-pill">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>
                  EN / Tagalog AI
                </span>
              </div>
            </div>

            <div class="auth-web-card auth-pano-dock">
              <div class="auth-pano-handle" aria-hidden="true"></div>
              <div class="auth-dock-head">
                <h2>Sign in</h2>
                <p>Sync your scans, advisories, and treatment history</p>
              </div>

              <div class="auth-body">
                @if(session('auth_error'))
                  <div class="error-banner show" id="loginError">{{ session('auth_error') }}</div>
                @else
                  <div class="error-banner" id="loginError"></div>
                @endif

                @if(session('auth_success'))
                  <div class="success-banner show" id="loginSuccess">{{ session('auth_success') }}</div>
                @else
                  <div class="success-banner" id="loginSuccess"></div>
                @endif

                <!-- Lockout Countdown Alert Card -->
                <div class="lockout-countdown-card" id="loginLockoutCard" style="display: none;">
                  <div class="lockout-header">
                    <div class="lockout-icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                    </div>
                    <div class="lockout-text">
                      <h4>Temporary Login Lockout</h4>
                      <p id="loginLockoutMsg">Too many incorrect password attempts.</p>
                    </div>
                  </div>
                  <div class="lockout-timer-wrap">
                    <div class="lockout-time-label">Try again in:</div>
                    <div class="lockout-timer-display" id="loginLockoutTimer">00:30</div>
                  </div>
                  <div class="lockout-progress-bar">
                    <div class="lockout-progress-fill" id="loginLockoutProgress" style="width: 100%;"></div>
                  </div>
                </div>

                <form class="auth-form" id="loginForm" onsubmit="handleLogin(event); return false;" action="javascript:void(0);">
                  <div class="form-group">
                    <label for="loginEmail">Username or Email</label>
                    <div class="auth-input-wrap">
                      <svg class="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                      <input type="text" id="loginEmail" placeholder="Username or @gmail.com" required autocomplete="username">
                    </div>
                  </div>

                  <div class="form-group">
                    <div class="form-label-row">
                      <label for="loginPassword">Password</label>
                      <a href="javascript:void(0)" class="auth-forgot-link" onclick="showScreen('forgot-password')">Forgot?</a>
                    </div>
                    <div class="password-wrapper auth-input-wrap">
                      <svg class="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                      <input type="password" id="loginPassword" placeholder="Enter your password" required autocomplete="current-password">
                      <button type="button" class="toggle-password-btn" onclick="togglePassword('loginPassword', this)" aria-label="Show password">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                      </button>
                    </div>
                    <!-- Remaining Attempts Warning Badge below password input -->
                    <div class="attempts-warning-badge" id="loginAttemptsBadge" style="display: none;">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                      <span id="loginAttemptsText">Remaining login attempts before lockout: 2 / 3</span>
                    </div>
                  </div>

                  <button type="submit" class="auth-btn" id="loginBtn">Sign In</button>
                </form>

                <div class="auth-or-divider">
                  <span></span>
                  <p>or</p>
                  <span></span>
                </div>

                <!-- Instant Direct Google Sign-In Button -->
                <a href="{{ route('auth.google.redirect') }}?mode=login" class="google-auth-btn" style="text-decoration: none;">
                  <svg viewBox="0 0 24 24" width="18" height="18">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                  <span>Continue with Google</span>
                </a>

                <div class="auth-switch">
                  <span>New here? </span>
                  <a href="javascript:void(0)" onclick="showScreen('register')">Create account</a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 2: REGISTER ═══════════ -->
      <section class="screen" id="register">
        <div class="auth-pano-layout">
          <header class="auth-pano-topbar">
            <div class="auth-pano-brand">
              <img src="{{ asset('images/logo.png') }}" alt="Oryzatix Logo" class="auth-app-logo">
              <strong>Oryzatix</strong>
            </div>
            <div class="auth-pano-actions">
              <span class="auth-pano-pill auth-pano-lang-pill">EN / Tagalog</span>
              <button type="button" class="auth-pano-pill" onclick="showScreen('login')">&larr; Sign In</button>
            </div>
          </header>

          <div class="auth-pano-main">
            <div class="auth-pano-hero">
              <h1>Join the field<br>network.</h1>
              <p>Create your free account to save leaf diagnoses, track field health, and receive agricultural extension advisories.</p>
              <div class="auth-pano-features" aria-label="Oryzatix highlights">
                <span class="auth-pano-feat-pill">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22c4-4 8-7.5 8-13a8 8 0 1 0-16 0c0 5.5 4 9 8 13z"/><circle cx="12" cy="9" r="2.5"/></svg>
                  6 Rice Conditions
                </span>
                <span class="auth-pano-feat-pill">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/></svg>
                  PhilRice Guides
                </span>
                <span class="auth-pano-feat-pill">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>
                  EN / Tagalog AI
                </span>
              </div>
            </div>

            <div class="auth-web-card auth-pano-dock">
              <div class="auth-pano-handle" aria-hidden="true"></div>
              <div class="auth-dock-head">
                <h2>Create account</h2>
                <p>Start saving leaf scans and treatment guides</p>
              </div>

              <div class="auth-body">
                <div class="error-banner" id="registerError"></div>
                <div class="success-banner" id="registerSuccess"></div>

                <form class="auth-form" id="registerForm" onsubmit="handleRegister(event); return false;" action="javascript:void(0);">
                  <div class="form-group">
                    <label for="regName">Full Name</label>
                    <div class="auth-input-wrap">
                      <svg class="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                      <input type="text" id="regName" placeholder="Enter your full name" required autocomplete="name">
                    </div>
                  </div>

                  <div class="form-group">
                    <label for="regEmail">Email Address</label>
                    <div class="auth-input-wrap">
                      <svg class="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                      <input type="email" id="regEmail" placeholder="yourname@gmail.com" required autocomplete="email">
                    </div>
                  </div>

                  <div class="form-group">
                    <label for="regLocation">Farm Location</label>
                    <div class="auth-input-wrap">
                      <svg class="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                      <input type="text" id="regLocation" placeholder="e.g. Barangay San Jose, Roxas" autocomplete="address-level2">
                    </div>
                  </div>

                  <div class="form-group">
                    <label for="regPassword">Password</label>
                    <div class="password-wrapper auth-input-wrap">
                      <svg class="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                      <input type="password" id="regPassword" placeholder="At least 6 characters" minlength="6" required autocomplete="new-password">
                      <button type="button" class="toggle-password-btn" onclick="togglePassword('regPassword', this)" aria-label="Show password">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                      </button>
                    </div>
                  </div>

                  <div class="form-group">
                    <label for="regPasswordConfirm">Confirm Password</label>
                    <div class="password-wrapper auth-input-wrap">
                      <svg class="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                      <input type="password" id="regPasswordConfirm" placeholder="Confirm password" minlength="6" required autocomplete="new-password">
                      <button type="button" class="toggle-password-btn" onclick="togglePassword('regPasswordConfirm', this)" aria-label="Show password">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                      </button>
                    </div>
                  </div>

                  <div class="ory-consent">
                    <input type="checkbox" id="regTerms" required aria-labelledby="consentPrefix consentLink" />
                    <span><label for="regTerms" id="consentPrefix">I agree to the Oryzatix</label> <button type="button" id="consentLink" aria-haspopup="dialog" onclick="document.getElementById('signupTerms').showModal()">Terms &amp; Conditions</button>.</span>
                  </div>
                  <dialog id="signupTerms" aria-labelledby="signupTermsTitle">
                    <header><h2 id="signupTermsTitle">Terms &amp; Conditions</h2><button type="button" aria-label="Close terms" onclick="document.getElementById('signupTerms').close()">×</button></header>
                    <p><strong>Your account.</strong> Provide accurate account information and keep your sign-in details private.</p>
                    <p><strong>Rice-leaf photos.</strong> Upload only images you have permission to share.</p>
                    <p><strong>Scan results and AI replies.</strong> Use Oryzatix for rice crop monitoring. Scan results and AI replies are guidance. Consult a qualified agricultural professional before making treatment decisions.</p>
                    <p><strong>Staff advisories.</strong> Staff can review saved scans and provide advisories.</p>
                  </dialog>
                  <button type="submit" class="auth-btn" id="regBtn">Create Account</button>
                </form>

                <div class="auth-or-divider">
                  <span></span>
                  <p>or</p>
                  <span></span>
                </div>

                <!-- Instant Direct Google Sign-Up Button -->
                <form method="post" action="{{ route('auth.google.signup') }}" onsubmit="const consent = document.getElementById('regTerms'); if (!consent.reportValidity()) return false; this.elements.terms_accepted.value = consent.checked ? '1' : '';">
                  @csrf
                  <input type="hidden" name="mode" value="register">
                  <input type="hidden" name="terms_accepted">
                  <button type="submit" class="google-auth-btn">
                  <svg viewBox="0 0 24 24" width="18" height="18">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                  <span>Continue with Google</span>
                </button></form>

                <div class="auth-switch">
                  <span>Already have an account? </span>
                  <a href="javascript:void(0)" onclick="showScreen('login')">Sign In</a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 2B: FORGOT PASSWORD (OTP) ═══════════ -->
      <section class="screen" id="forgot-password">
        <div class="auth-pano-layout">
          <header class="auth-pano-topbar">
            <div class="auth-pano-brand">
              <img src="{{ asset('images/logo.png') }}" alt="Oryzatix Logo" class="auth-app-logo">
              <strong>Oryzatix</strong>
            </div>
            <div class="auth-pano-actions">
              <span class="auth-pano-pill auth-pano-lang-pill">EN / Tagalog</span>
              <button type="button" class="auth-pano-pill" onclick="showScreen('login')">&larr; Sign In</button>
            </div>
          </header>

          <div class="auth-pano-main">
            <div class="auth-pano-hero">
              <h1>Account<br>recovery.</h1>
              <p>We'll send a 6-digit verification code to your registered email so you can reset your password securely.</p>
            </div>

            <div class="auth-web-card auth-pano-dock">
              <div class="auth-pano-handle" aria-hidden="true"></div>
              <div class="auth-dock-head">
                <div class="auth-dock-icon" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>
                </div>
                <h2>Forgot password?</h2>
                <p>Recover your account using an email OTP code</p>
              </div>

              <div class="auth-body">
                <div class="error-banner" id="forgotError"></div>
                <div class="success-banner" id="forgotSuccess"></div>

                <!-- STEP 1: Enter Email to receive 6-digit OTP -->
                <div id="forgotStep1">
                  <form class="auth-form" onsubmit="handleSendOtp(event); return false;" action="javascript:void(0);">
                    <div class="form-group">
                      <label for="forgotEmail">Registered Email Address</label>
                      <div class="auth-input-wrap">
                        <svg class="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                        <input type="email" id="forgotEmail" placeholder="yourname@gmail.com" required autocomplete="email">
                      </div>
                    </div>

                    <button type="submit" class="auth-btn" id="btnSendOtp">Send Verification Code</button>
                  </form>
                </div>

                <!-- STEP 2: Enter OTP Code and Set New Password -->
                <div id="forgotStep2" style="display: none;">
                  <div class="otp-sent-info-card">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                    <div>
                      <span>Verification code sent to:</span>
                      <strong id="forgotSentEmailText">user@gmail.com</strong>
                    </div>
                  </div>

                  <form class="auth-form" onsubmit="handleResetPassword(event); return false;" action="javascript:void(0);">
                    <div class="form-group">
                      <label for="forgotOtp">6-Digit Verification Code (OTP)</label>
                      <input type="text" id="forgotOtp" placeholder="Enter 6-digit code" maxlength="6" pattern="[0-9]{6}" required autocomplete="one-time-code" style="letter-spacing: 4px; font-weight: 800; font-size: 18px; text-align: center;">
                    </div>

                    <div class="form-group">
                      <label for="forgotNewPassword">New Password</label>
                      <div class="password-wrapper auth-input-wrap">
                        <svg class="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                        <input type="password" id="forgotNewPassword" placeholder="Enter new password (min 6 chars)" minlength="6" required autocomplete="new-password">
                        <button type="button" class="toggle-password-btn" onclick="togglePassword('forgotNewPassword', this)" aria-label="Show password">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        </button>
                      </div>
                    </div>

                    <div class="form-group">
                      <label for="forgotNewPasswordConfirm">Confirm New Password</label>
                      <div class="password-wrapper auth-input-wrap">
                        <svg class="auth-input-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                        <input type="password" id="forgotNewPasswordConfirm" placeholder="Confirm new password" minlength="6" required autocomplete="new-password">
                        <button type="button" class="toggle-password-btn" onclick="togglePassword('forgotNewPasswordConfirm', this)" aria-label="Show password">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        </button>
                      </div>
                    </div>

                    <button type="submit" class="auth-btn" id="btnResetPassword">Reset Password</button>

                    <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 10px;">
                      <a href="javascript:void(0)" class="auth-forgot-link" onclick="handleResendOtp()">Resend Code</a>
                      <a href="javascript:void(0)" class="auth-forgot-link" onclick="changeForgotEmail()">Change Email</a>
                    </div>
                  </form>
                </div>

                <div class="auth-or-divider">
                  <span></span>
                  <p>or</p>
                  <span></span>
                </div>

                <div class="auth-switch">
                  <a href="javascript:void(0)" onclick="showScreen('login')">&larr; Back to Sign In</a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 3: SPLASH ═══════════ -->
      <section class="screen" id="splash" onclick="checkAuthAndProceed()">
        <div class="splash-logo">
          <img src="{{ asset('images/logo.png') }}" alt="Oryzatix Logo" style="width: 100%; height: 100%; object-fit: contain; border-radius: 50%;">
        </div>
        <h1>ORYZATIX</h1>
        <p>A rice leaf disease scanner with severity levels pending expert assessment</p>
        <div class="tap-hint">Click anywhere to continue →</div>
      </section>

      <!-- ═══════════ SCREEN 4: HOME / DASHBOARD ═══════════ -->
      <section class="screen{{ $initialScreenId === 'home' ? ' active' : '' }}" id="home">
        <div class="board-head">
          <div class="board-head-title">
            <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><g class="head-sun"><path stroke="#f2b632" stroke-width="3" d="M24 3v4M9 9l3 3M39 9l-3 3M4 23h4M40 23h4"/><circle cx="24" cy="23" r="10" fill="#f2b632"/></g><g class="head-moon"><path fill="#ecd07c" d="M33 26A13 13 0 1 1 22 6a10 10 0 0 0 11 20z"/><path fill="#f2b632" d="M37 6l1.300 3.200L41.500 10.500l-3.200 1.300L37 15l-1.300-3.200-3.200-1.300 3.200-1.300z"/></g><path fill="#56a03a" d="M4 35c7-5 13-5 20-1s13 4 20-1v10H4z"/><path d="M12 43c0-4-1-6-3-8M24 43c0-4 0-6 0-9M36 43c0-4 1-6 3-8"/></svg></span>
            <div class="head-text">
              <h1 id="homeBoardTitle">Welcome</h1>
              <p id="homeBoardSummary"></p>
            </div>
            <span class="board-date"></span>
          </div>
          <div class="board-stats three">
            <div class="board-stat"><strong id="homeStatTotal">0</strong><span data-en="Your scans" data-tl="Mga scan mo">Your scans</span></div>
            <div class="board-stat alert"><strong id="homeStatDiseased">0</strong><span data-en="Not healthy" data-tl="May sakit">Not healthy</span></div>
            <div class="board-stat"><strong id="homeStatHealthy">0</strong><span data-en="Healthy" data-tl="Malusog">Healthy</span></div>
          </div>
        </div>
        <div class="board-dash">
          <section class="board-spot" id="homeBoardSpot" aria-label="Selected scan" aria-live="polite" aria-busy="true"></section>
          <div class="board-lanes" id="homeBoardLanes" aria-busy="true"><span class="sr-only" role="status">Loading your scans...</span></div>
          <section class="board-recent" id="homeBoardRecent" aria-label="Recent scans"></section>
        </div>
      </section>

      <!-- ═══════════ SCREEN 5: DISEASE SCANNER ═══════════ -->
      <section class="screen" id="scan">
        <div class="page-intro">
          <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><path stroke="#14532d" stroke-width="3" d="M4 13V7a3 3 0 0 1 3-3h6M35 4h6a3 3 0 0 1 3 3v6M4 35v6a3 3 0 0 0 3 3h6"/><g transform="translate(5 4) scale(.72)"><g><path fill="#56a03a" d="M8 40C8 20 20 8 41 7c0 21-12 33-33 33z"/><path d="M8 40L31 17"/></g></g><path stroke="#14532d" stroke-width="5" d="M37 37l7 7"/><circle cx="31" cy="31" r="8.500" fill="#fff" fill-opacity=".82"/><path fill="#f2b632" d="M31 26.500c2 2 2 7 0 9-2-2-2-7 0-9z"/></svg></span>
          <div class="head-text">
            <h2>A closer look at your crop</h2>
            <p>Upload a clear photo or use your camera. Keep the leaf in focus with good, even lighting.</p>
          </div>
        </div>
        <aside class="board-scan-tips">
          <h3 data-en="For a clear result" data-tl="Para sa malinaw na resulta">For a clear result</h3>
          <p data-en="Frame one real rice leaf inside the box." data-tl="Ilagay ang isang tunay na dahon ng palay sa loob ng kahon.">Frame one real rice leaf inside the box.</p>
          <p data-en="Use natural daylight." data-tl="Gumamit ng natural na liwanag ng araw.">Use natural daylight.</p>
          <p data-en="Avoid blurry photos and objects that are not rice." data-tl="Iwasan ang malabong larawan at mga bagay na hindi palay.">Avoid blurry photos and objects that are not rice.</p>
          <h3 data-en="What it can find" data-tl="Ang kaya nitong matukoy">What it can find</h3>
          <ul>
            <li>Leaf Blast</li><li>Bacterial Leaf Blight</li><li>Brown Spot</li><li>Sheath Blight</li><li>Rice Tungro Disease</li><li>Healthy rice leaf</li>
          </ul>
        </aside>
        <div class="scan-box-wrapper">
          <div class="camera-viewfinder" id="cameraViewfinder">
            <video id="cameraStream" autoplay playsinline muted></video>
            <div class="scan-laser-line"></div>
            <div class="corner-marker tl"></div>
            <div class="corner-marker tr"></div>
            <div class="corner-marker bl"></div>
            <div class="corner-marker br"></div>
            <div class="scan-overlay" id="scanOverlay">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z"/><path d="M7 12h10"/><path d="M12 7v10"/></svg>
              <p id="scanOverlayText">Position leaf inside the viewfinder box</p>
            </div>
          </div>

          <div class="scan-controls">
            <button class="secondary-btn" title="Gallery Upload" onclick="document.getElementById('fileInput').click();">
              <span class="scan-control-label">Upload photo</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
            </button>
            <button class="capture-btn" id="shutterBtn" onclick="handleCaptureClick()" title="Capture Leaf Photo"><span class="scan-control-label">Capture leaf</span></button>
            <button class="secondary-btn" id="cameraToggleBtn" title="Toggle Live Camera" onclick="toggleLiveCamera()">
              <span class="scan-control-label">Live camera</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            </button>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 6: LOADING / ANALYZING ═══════════ -->
      <section class="screen" id="loading">
        <div class="scan-animation">
          <video id="scanAnimation" src="{{ asset('images/scanning-leaf.mp4') }}" poster="{{ asset('images/scanning-leaf.jpg') }}" width="960" height="408" muted loop playsinline preload="none" aria-hidden="true" tabindex="-1"></video>
          <h2 class="scan-analysis-status" role="status">
            <span data-en="Scanning leaf…" data-tl="Sinusuri ang dahon…">Scanning leaf…</span>
            <i aria-hidden="true"></i>
          </h2>
        </div>
      </section>

      <!-- ═══════════ SCREEN 7: DETECTION RESULTS ═══════════ -->
      <section class="screen" id="results">
        <div class="detection-info-empty" id="detectionInfoEmpty" role="status" aria-live="polite">
          <span class="detection-info-empty__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>
          </span>
          <h2 data-en="No detection yet" data-tl="Wala pang resulta ng pagsusuri">No detection yet</h2>
          <p data-en="Scan a rice leaf to see its diagnosis and severity information here." data-tl="Mag-scan ng dahon ng palay upang makita rito ang diagnosis at impormasyon ng tindi.">Scan a rice leaf to see its diagnosis and severity information here.</p>
          <button type="button" onclick="showScreen('scan')" data-en="Start a Scan" data-tl="Magsimula ng Scan">Start a Scan</button>
        </div>
        <button type="button" class="result-image-card disease-blast" id="resultImageCard" onclick="openResultImagePreview()" aria-label="Open detection image preview" title="Click to enlarge">
          <svg class="default-leaf-icon" id="resultImageCardIcon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
          <span class="result-image-zoom-hint" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>
            Enlarge
          </span>
          <span class="result-overlay">
            <span class="date-tag" id="resultDateTag">Today</span>
          </span>
        </button>

        <div class="result-diagnosis warning" id="resultDiagnosis">
          <div class="diag-icon warn" id="resultDiagIcon" data-image-base="{{ asset('images/treatment') }}">
            <img src="{{ asset('images/treatment/leaf-blast-cartoon.png') }}" alt="Leaf Blast illustration" width="48" height="48">
          </div>
          <div class="diag-text">
            <h3 id="resultDiseaseName" tabindex="-1">Leaf Blast</h3>
            <p id="resultScientificName">Caused by <em>Magnaporthe oryzae</em></p>
          </div>
        </div>
        <div class="scan-save-status" id="resultSaveStatus" role="status" aria-live="polite" style="display:none;">
          <span id="resultSaveStatusText"></span>
        </div>

        <div class="severity-meter severity-summary" data-severity="unassessed">
          <svg class="severity-ring" viewBox="0 0 84 84" aria-hidden="true">
            <circle class="severity-ring-track" cx="42" cy="42" r="34" pathLength="100"/>
            <circle class="severity-ring-fill" id="resultSeverityRing" cx="42" cy="42" r="34" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 42 42)"/>
            <text class="severity-ring-text" id="resultSeverityRingText" x="42" y="47" text-anchor="middle">–</text>
          </svg>
          <div class="severity-summary-text">
            <h4 id="resultSeverityHeading">Severity level</h4>
            <span class="severity-readout" id="resultSeverityReadout" role="status" aria-live="polite">Not assessed</span>
            <p class="severity-explain" id="resultSeverityExplain">Severity level has not been assessed.</p>
            <p class="severity-note" id="resultSeverityNote" hidden></p>
          </div>
        </div>

        <div class="symptoms-card">
          <h4 id="resultSymptomsHeading">Symptoms, Cause, and Field Impact</h4>
          <p id="resultSymptomsText">Spindle-shaped lesions with reddish-brown borders identified on leaf blades.</p>
          <div class="symptoms-card-footer">
            <button type="button" class="symptoms-action-btn speak-btn" id="resultSpeakBtn" onclick="speakResultSymptoms(this)" title="Read aloud / Stop">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
              <span id="resultSpeakBtnText">Read</span>
            </button>
            <button type="button" class="symptoms-action-btn translate-btn" id="resultTranslateBtn" onclick="toggleResultSymptomsTranslation()" title="Translate Result Symptoms">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1 4-10z"/></svg>
              <span id="resultTranslateBtnText">Translate to Tagalog</span>
            </button>
          </div>
        </div>

        <!-- ═══════════ RECOMMENDED TREATMENT & WHAT TO APPLY CARD ═══════════ -->
        <div class="result-treatment-card" id="resultTreatmentCard" style="margin-top: 16px; background: var(--surface, #ffffff); border: 1px solid var(--neutral-200, #e5e7eb); border-radius: 14px; padding: 18px; box-shadow: 0 1px 3px rgba(0,0,0,0.04);">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 8px; background: rgba(22, 101, 52, 0.1); color: #166534;">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22v-9"/><path d="M12 13C8 13 4 9 4 4c5 0 9 4 9 9z"/><path d="M12 8c2-3 5-4 8-4 0 5-4 9-8 9"/></svg>
              </span>
              <h4 id="resultTreatmentCardHeading" style="font-size: 15px; font-weight: 700; color: var(--neutral-900, #111827); margin: 0;">Recommended Treatment & Care</h4>
            </div>
            <button type="button" onclick="showScreen('treatment');" style="display: inline-flex; align-items: center; gap: 4px; padding: 5px 12px; font-size: 12px; font-weight: 600; color: #166534; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; cursor: pointer; transition: all 0.2s;">
              <span id="resultTreatmentGuideLinkText">Full Guide & Dosage</span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
            </button>
          </div>

          <!-- Official Staff / Agronomist Advisory Callout (If Available) -->
          <div id="resultStaffAdvisoryBox" style="display: none; background: #eff6ff; border-left: 4px solid #3b82f6; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px;">
            <div style="display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 700; color: #1e40af; margin-bottom: 4px;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              <span id="resultStaffAdvisoryHeader">Opisyal na Payo mula sa Agriculturist / Staff</span>
            </div>
            <p id="resultStaffAdvisoryText" style="font-size: 13px; color: #1e3a8a; line-height: 1.5; margin: 0; font-weight: 500;"></p>
          </div>

          <!-- Dynamic List of Suggestions to Apply -->
          <div id="resultTreatmentItemsList" style="display: flex; flex-direction: column; gap: 10px;">
            <!-- JS populated with chemical & organic items with tags and dosages -->
          </div>
        </div>

        <div class="action-buttons" style="margin-top: 16px;">
          <button class="btn-treatment" id="resultBtnTreatment" onclick="showScreen('treatment');">View Treatment Guide</button>
          <button class="btn-ai-consult" id="resultBtnAiConsult" onclick="consultAboutCurrentDisease()">Ask AI Assistant</button>
          <button class="btn-newscan" id="resultBtnNewScan" onclick="showScreen('scan')">New Scan</button>
        </div>
      </section>

      <!-- ═══════════ SCREEN 7B: UNRECOGNIZED / NOT IN DATASET ═══════════ -->
      <section class="screen" id="unrecognized-result">
        <div class="unrecognized-card">
          <div class="unrec-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="28" height="28"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></div>
          <h2 id="unrecTitle" tabindex="-1" aria-describedby="unrecMessage" data-en="Scan Result Needs Review" data-tl="Kailangang Suriin ang Resulta">Scan Result Needs Review</h2>
          <p class="unrec-subtitle" id="unrecMessage" style="font-size: 15px; font-weight: 600; color: #b91c1c;">The scanner could not confidently identify this image. Try a clear, close-up photo of one rice leaf in natural light.</p>
          <p id="unrecPrediction" style="display: none; margin: 12px 0 20px; padding: 12px 16px; border: 1px solid #fcd34d; border-radius: 12px; background: #fffbeb; color: #78350f; font-size: 14px; line-height: 1.5;"></p>

          <div class="unrec-box">
            <h4 data-en="Scanner Classes:" data-tl="Mga Klase ng Scanner:">Scanner Classes:</h4>
            <ul>
              <li><strong>Bacterial Leaf Blight (BLB)</strong></li>
              <li><strong>Brown Spot (Bipolaris oryzae)</strong></li>
              <li><strong>Sheath Blight (Rhizoctonia solani)</strong></li>
              <li><strong>Rice Tungro Disease (RTBV/RTSV)</strong></li>
              <li><strong>Leaf Blast (Magnaporthe oryzae)</strong></li>
              <li><strong>Healthy Rice Leaves</strong></li>
            </ul>
            <p style="margin: 10px 0 0; font-size: 12px; color: #475569;">The scanner also checks that the photo shows a rice leaf and may reject other images.</p>
          </div>

          <div class="unrec-tips">
            <p><strong>Scanning Guidelines:</strong></p>
            <p>• Make sure the photo clearly frames a real rice plant leaf.<br>
            • Avoid blurry photos, non-rice objects, or poor indoor lighting.<br>
            • Position leaf blade directly in natural daylight.</p>
          </div>

          <div class="action-buttons" style="margin-top: 24px;">
            <button class="btn-treatment" onclick="showScreen('scan')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
              <span>Scan Another Leaf</span>
            </button>
            <button class="btn-newscan" onclick="showScreen('home')">Back to Dashboard</button>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 8: TREATMENT GUIDE ═══════════ -->
      <section class="screen" id="treatment">
        <div class="page-intro">
          <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><path fill="#9ccc4f" d="M26 22C26 13 33 8 44 8c0 10-7 15-18 14zM26 22l10-8"/><path fill="#fff" d="M8 20h18a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V23a3 3 0 0 1 3-3z"/><path fill="#56a03a" d="M5 28h24v10H5z"/><path fill="#f2b632" d="M11 12h12v8H11z"/><path fill="#14532d" d="M9 6h13a3 3 0 0 1 3 3v3H9z"/><path stroke="#fff" stroke-width="2.600" d="M17 30v6M14 33h6"/></svg></span>
          <div class="head-text">
            <h2>Care for every leaf</h2>
            <p>Explore disease-specific guidance, cultural practices, and treatment options.</p>
          </div>
        </div>
        <div class="disease-selector-bar" id="treatmentDiseasePills">
          <button class="disease-pill active" onclick="switchTreatmentDisease('blast')"><img class="board-pill-photo" src="{{ asset('images/diseases/blast.webp') }}" alt="" loading="lazy"><span>Leaf Blast</span></button>
          <button class="disease-pill" onclick="switchTreatmentDisease('blb')"><img class="board-pill-photo" src="{{ asset('images/diseases/blb.webp') }}" alt="" loading="lazy"><span>Bacterial Blight</span></button>
          <button class="disease-pill" onclick="switchTreatmentDisease('brown_spot')"><img class="board-pill-photo" src="{{ asset('images/diseases/brown_spot.webp') }}" alt="" loading="lazy"><span>Brown Spot</span></button>
          <button class="disease-pill" onclick="switchTreatmentDisease('sheath_blight')"><img class="board-pill-photo" src="{{ asset('images/diseases/sheath_blight-disease-info.jpg') }}" alt="" loading="lazy"><span>Sheath Blight</span></button>
          <button class="disease-pill" onclick="switchTreatmentDisease('tungro')"><img class="board-pill-photo" src="{{ asset('images/diseases/tungro.jpg') }}" alt="" loading="lazy"><span>Rice Tungro</span></button>
          <button class="disease-pill" onclick="switchTreatmentDisease('healthy')"><img class="board-pill-photo" src="{{ asset('images/diseases/healthy.jpg') }}" alt="" loading="lazy"><span>Healthy Care</span></button>
        </div>

        <!-- Disease Severity Level Selector (Active for BLB & Tungro) -->
        <div class="blb-severity-pills-bar" id="blbSeverityPillsBar" style="display: none;">
          <button class="blb-sev-pill" id="blbSevMildBtn" onclick="switchDiseaseSeverity('mild')">Mild</button>
          <button class="blb-sev-pill" id="blbSevModerateBtn" onclick="switchDiseaseSeverity('moderate')">Moderate</button>
          <button class="blb-sev-pill" id="blbSevSevereBtn" onclick="switchDiseaseSeverity('severe')">Severe</button>
        </div>

        <div class="treat-disease-card">
          <div class="treat-disease-icon" id="treatDiseaseIcon" data-image-base="{{ asset('images/treatment') }}">
            <img src="{{ asset('images/treatment/leaf-blast-cartoon.png') }}" alt="Leaf Blast illustration" width="50" height="50">
          </div>
          <div class="treat-disease-info">
            <h3 id="treatDiseaseName">Leaf Blast</h3>
            <p id="treatDiseaseSub">Severity not assessed</p>
          </div>
        </div>

        <div id="treatSeverityNotice" style="display:none; margin:12px 0; padding:12px 14px; border-radius:10px; background:#f8fafc; border:1px solid #cbd5e1; color:#334155; font-size:13px; line-height:1.5;">
          Severity has not been assessed. The guidance below is general; do not choose severity-based treatment or dosage from this scan.
        </div>

        <div class="treatment-tabs" id="treatmentTabs">
          <button class="active" onclick="switchTreatment('organic')">Organic & Cultural</button>
          <button onclick="switchTreatment('chemical')">Chemical Controls</button>
        </div>

        <div class="treatment-list" id="organicList"></div>
        <div class="treatment-list" id="chemicalList" style="display: none;"></div>

        <div class="dosage-calculator-card">
          <h4>Spray Dosage & Field Area Calculator</h4>
          <p>Enter field size to calculate recommended mixture and water volume:</p>
          <div class="dosage-inputs">
            <input type="number" id="calcFieldArea" value="1" min="0.1" step="0.1" oninput="calculateDosage()">
            <select id="calcAreaUnit" onchange="calculateDosage()">
              <option value="hectare">Hectare (ha)</option>
              <option value="sqm">Sq. Meters (m²)</option>
            </select>
          </div>
          <div class="dosage-result-box" id="dosageResultText">
            Choose a treatment and check its product label before calculating a dose.
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 9: SCAN HISTORY ═══════════ -->
      <section class="screen" id="staff-directory">
        <div class="page-intro">
          <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><path fill="#56a03a" d="M6 44c0-9 6-14 13-14s13 5 13 14z"/><circle cx="19" cy="20" r="7.500" fill="#d99a66"/><path fill="#ecd07c" d="M5 17L19 5l14 12c-8 3-20 3-28 0z"/><rect x="31" y="22" width="13" height="20" rx="3" fill="#fff"/><path d="M35.500 38h4"/><path fill="#d8ef73" d="M34 25h7v9h-7z"/></svg></span>
          <div class="head-text">
            <h2 data-en="Extension Staff" data-tl="Mga Extension Staff">Extension Staff</h2>
            <p data-en="Call, text or email an agricultural extension worker for help with your rice field." data-tl="Tawagan, i-text o i-email ang isang agricultural extension worker para sa tulong sa inyong palayan.">Call, text or email an agricultural extension worker for help with your rice field.</p>
          </div>
        </div>
        <label class="staff-dir-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <span class="sr-only">Search extension staff</span>
          <input type="search" id="staffDirectorySearch" placeholder="Search by name, location, phone or email" oninput="renderStaffDirectory()" autocomplete="off">
        </label>
        <div class="staff-dir-list" id="staffDirectoryList" aria-live="polite"></div>
      </section>

      <section class="screen" id="history">
        <div class="page-intro">
          <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><circle cx="22" cy="23" r="18" fill="#fff"/><path stroke="#14532d" stroke-width="2.600" d="M22 12v11l-7 4"/><path d="M22 7v1.500M6.500 23H8M22 39v-1.500"/><path fill="#56a03a" d="M24 44c0-12 7-19 20-19 0 12-7 19-20 19z"/><path d="M24 44l13-12"/></svg></span>
          <div class="head-text">
            <h2>Follow your crop's health</h2>
            <p>Review past detections and find the guidance you need for your next step.</p>
          </div>
        </div>
        <!-- Scan totals: each tile also filters the list below -->
        <div class="user-tiles" role="group" aria-label="Filter scans by severity">
          <button type="button" class="user-tile active" data-history-filter="all" aria-pressed="true" onclick="setHistoryFilter('all')">
            <span class="user-tile-count" id="statAll">0</span>
            <span class="user-tile-label">All scans</span>
          </button>
          <button type="button" class="user-tile" data-history-filter="healthy" aria-pressed="false" onclick="setHistoryFilter('healthy')">
            <span class="user-tile-count sev-healthy" id="statHealthy">0</span>
            <span class="user-tile-label">Healthy</span>
          </button>
          <button type="button" class="user-tile" data-history-filter="mild" aria-pressed="false" onclick="setHistoryFilter('mild')">
            <span class="user-tile-count sev-mild" id="statMild">0</span>
            <span class="user-tile-label">Mild</span>
          </button>
          <button type="button" class="user-tile" data-history-filter="moderate" aria-pressed="false" onclick="setHistoryFilter('moderate')">
            <span class="user-tile-count sev-moderate" id="statModerate">0</span>
            <span class="user-tile-label">Moderate</span>
          </button>
          <button type="button" class="user-tile" data-history-filter="severe" aria-pressed="false" onclick="setHistoryFilter('severe')">
            <span class="user-tile-count sev-severe" id="statSevere">0</span>
            <span class="user-tile-label">Severe</span>
          </button>
        </div>
        <div class="history-load-status" id="historyLoadStatus" role="status" aria-live="polite" style="display:none;"></div>

        <div class="history-filter-card">
          <div class="history-search-input-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input type="text" class="history-search-input" id="historySearchInput" placeholder="Search disease name, pathogen, or date..." oninput="filterHistoryList()">
          </div>
          <div class="history-filter-controls">
            <div class="history-select-wrap">
              <label for="historyFilterSelect">Filter:</label>
              <select id="historyFilterSelect" onchange="setHistoryFilter(this.value)">
                <option value="all">All Scans</option>
                <option value="healthy">Healthy</option>
                <option value="mild">Mild</option>
                <option value="moderate">Moderate</option>
                <option value="severe">Severe</option>
                <option value="unassessed">Severity not assessed</option>
                <option value="blast">Leaf Blast</option>
                <option value="blb">BLB</option>
                <option value="brown_spot">Brown Spot</option>
                <option value="sheath_blight">Sheath Blight</option>
                <option value="tungro">Tungro</option>
              </select>
            </div>
            <button class="btn-refresh" id="historyRefreshButton" type="button" onclick="loadHistory()" title="Refresh Scan History" aria-label="Refresh Scan History">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div class="history-table-wrapper" id="historyTableWrapper">
          <div class="history-bulk-toolbar" id="historyBulkToolbar">
            <label class="history-select-page">
              <input type="checkbox" id="historySelectPage" onchange="toggleCurrentHistoryPage(this.checked)" aria-label="Select all scans on this page">
              <span>Select all on this page</span>
            </label>
            <div class="history-bulk-actions">
              <span class="history-selected-count" id="historySelectedCount">0 selected</span>
              <button type="button" class="history-delete-selected" id="historyDeleteSelectedButton" onclick="deleteSelectedHistoryScans()" disabled>Delete selected</button>
            </div>
            <p class="history-bulk-error" id="historyBulkDeleteError" role="alert" style="display:none;"></p>
          </div>
          <div class="admin-table-card">
            <div class="table-responsive">
            <table class="admin-table history-records-table">
              <thead>
                <tr>
                  <th style="width: 65px;">Photo</th>
                  <th>User</th>
                  <th>Predicted Disease</th>
                  <th>Confidence / Accuracy</th>
                  <th>Severity Level</th>
                  <th>Date & Time</th>
                  <th style="text-align: right; width: 120px;">Action</th>
                </tr>
              </thead>
              <tbody id="historyTableBody" aria-busy="true">
                <tr class="app-skeleton-status-row"><td colspan="7"><span class="sr-only" role="status">Loading scan records...</span></td></tr>
                <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar short"></span></td></tr>
                <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar short"></span></td></tr>
                <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar short"></span></td></tr>
                </tbody>
            </table>
          </div>
          </div>

          <div class="history-pagination-bar" id="historyPaginationBar">
            <div class="pagination-info" id="historyPaginationInfo">Showing 1-10 of 0 scans</div>
            <div class="pagination-controls" id="historyPaginationControls">
              <!-- Paginated numbers -->
            </div>
          </div>
        </div>

        <div id="historyEmptyMessage" style="display:none; padding: 40px 20px; text-align:center; color: var(--neutral-500); font-size: 13.5px; font-weight:600;">
          No scan records found.<br>
          <button class="auth-btn" style="width:auto; display:inline-flex; margin-top:14px; padding:10px 20px;" onclick="navigateTo('scan')">Start a Scan</button>
        </div>
      </section>

      <!-- ═══════════ SCREEN 10: AI CONSULTATION ═══════════ -->
      <section class="screen voice-companion" id="consultation">
        <aside class="ory-rail" aria-label="Choose a scan to ask about">
          <h3 data-en="Ask about a scan" data-tl="Magtanong tungkol sa scan">Ask about a scan</h3>
          <p data-en="Pick a scan and Ory will know which leaf you mean." data-tl="Pumili ng scan para malaman ni Ory kung aling dahon ito.">Pick a scan and Ory will know which leaf you mean.</p>
          <div id="oryScanList"></div>
        </aside>
        <div class="chat-header">
          <div class="ai-avatar">
            <img src="{{ asset('images/oryzatix-farm-assistant.png') }}?v={{ $assistantMascotAssetVersion }}" alt="Oryzatix farm robot assistant" width="50" height="50" decoding="async">
          </div>
          <div class="chat-header-info">
            <h3 data-en="Ory · Rice AI Assistant" data-tl="Ory · Katulong sa pagsasaka ng palay">Ory · Rice AI Assistant</h3>
            <p id="consultationStatusText" data-online-en="Your rice-farming companion · English / Tagalog" data-online-tl="Kasama mo sa pagsasaka ng palay · Ingles / Tagalog" data-offline-en="Internet required for AI consultation" data-offline-tl="Kailangan ng internet para sa AI consultation">Your rice-farming companion · English / Tagalog</p>
          </div>
          <div class="chat-header-actions">
            <button type="button" class="chat-mute-btn" id="aiMuteToggleBtn" onclick="toggleAiVoiceMute()" title="Mute/Unmute AI Voice">
              <svg id="aiMuteIcon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
              <span id="aiMuteText">Voice: On</span>
            </button>
            <button type="button" class="clear-chat-btn" onclick="confirmClearChat()" title="Clear Chat">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              <span class="clear-chat-text">Clear Chat</span>
            </button>
          </div>
        </div>

        <div class="consultation-offline-notice" id="consultationOfflineNotice" role="status" aria-live="polite" hidden>
          AI Consultant requires an internet connection. Scanning also requires internet. Previously saved records remain available on this device.
        </div>

        <div class="chat-messages" id="chatMessages">
          <div class="chat-time">Today · AI Assistant Active</div>
          <div class="chat-bubble ai ory-intro-message" data-lang="english" data-raw-content="Hi! I'm Ory, your Oryzatix farm assistant. Ask me about rice diseases, crop care, or what's happening in your field. You can type or speak in English or Tagalog.">
            <div class="chat-text-content">
              <p data-en="Hi! I'm Ory, your Oryzatix farm assistant. Ask me about rice diseases, crop care, or what's happening in your field. You can type or speak in English or Tagalog." data-tl="Kumusta! Ako si Ory, ang katuwang mo sa pagsasaka mula sa Oryzatix. Magtanong tungkol sa sakit ng palay, pangangalaga ng tanim, o mga nakikita mo sa bukid. Maaari kang mag-type o magsalita sa Ingles o Tagalog.">Hi! I'm Ory, your Oryzatix farm assistant. Ask me about rice diseases, crop care, or what's happening in your field. You can type or speak in English or Tagalog.</p>
            </div>
            <div class="chat-bubble-footer">
              <button type="button" class="translate-bubble-btn" onclick="translateAiBubble(this)" title="Translate message">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M5 8l6 6"/><path d="M4 14l6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="M22 22l-5-10-5 10"/><path d="M14 18h6"/></svg>
                <span>Translate to English</span>
              </button>
              <button type="button" class="audio-speaker-btn" onclick="toggleSpeechBubble(this)" title="Read aloud / Stop">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                <span>Read</span>
              </button>
            </div>
          </div>
        </div>

        <div class="ory-questions" id="oryQuestions" hidden></div>
        <div class="chat-input-bar">
          <div class="ory-attachment" id="oryAttachment" hidden></div>
          <div class="voice-input-prompt" data-en="TAP THE MIC TO SPEAK · ENGLISH OR TAGALOG" data-tl="PINDUTIN ANG MIKROPONO PARA MAGSALITA · INGLES O TAGALOG">TAP THE MIC TO SPEAK · ENGLISH OR TAGALOG</div>
          <div class="voice-input-controls">
            <button class="voice-btn" id="voiceBtn" onclick="toggleVoiceRecognition()" title="Voice Input" aria-label="Start voice input">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/></svg>
              <span data-en="Speak" data-tl="Magsalita">Speak</span>
            </button>
            <input type="text" id="chatInput" placeholder="Type a question..." data-en-placeholder="Type a question..." data-tl-placeholder="Mag-type ng tanong..." onkeypress="if(event.key==='Enter')sendMessage()">
            <button class="send-btn" onclick="sendMessage()" title="Send" aria-label="Send question">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            </button>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 10B: STAFF EXTENSION WORKER DASHBOARD ═══════════ -->
      <section class="screen{{ $initialScreenId === 'staff-dashboard' ? ' active' : '' }}" id="staff-dashboard">
        <div class="board-head">
          <div class="board-head-title">
            <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><g class="head-sun"><path stroke="#f2b632" stroke-width="3" d="M24 3v4M9 9l3 3M39 9l-3 3M4 23h4M40 23h4"/><circle cx="24" cy="23" r="10" fill="#f2b632"/></g><g class="head-moon"><path fill="#ecd07c" d="M33 26A13 13 0 1 1 22 6a10 10 0 0 0 11 20z"/><path fill="#f2b632" d="M37 6l1.300 3.200L41.500 10.500l-3.200 1.300L37 15l-1.300-3.200-3.200-1.300 3.200-1.300z"/></g><path fill="#56a03a" d="M4 35c7-5 13-5 20-1s13 4 20-1v10H4z"/><path d="M12 43c0-4-1-6-3-8M24 43c0-4 0-6 0-9M36 43c0-4 1-6 3-8"/></svg></span>
            <div class="head-text">
              <h1 id="staffBoardTitle">Welcome</h1>
              <p id="staffBoardSummary"></p>
            </div>
            <span class="board-date"></span>
            <button type="button" class="board-btn white" onclick="loadStaffDashboard()">Refresh data</button>
          </div>
          <div class="board-stats">
            <div class="board-stat"><strong id="staffStatTotalScans">0</strong><span>Field scans</span></div>
            <div class="board-stat alert"><strong id="staffStatActiveOutbreaks">0</strong><span>Need severity review</span></div>
            <div class="board-stat"><strong id="staffStatTotalFarmers">0</strong><span>Registered farmers</span></div>
            <div class="board-stat"><strong id="staffStatHealthyRatio">100%</strong><span>Healthy crop index</span></div>
          </div>
        </div>
        <div class="board-dash">
          <section class="board-spot" id="staffBoardSpot" aria-label="Selected scan" aria-live="polite" aria-busy="true"></section>
          <div class="board-lanes" id="staffBoardLanes" aria-busy="true"><span class="sr-only" role="status">Loading field scans...</span></div>
          <section class="board-recent" id="staffBoardRecent" aria-label="Recent scans"></section>
        </div>

        <!-- TAB 1: FARMER FIELD SCANS TABLE -->
        <div id="staffScansView">
          <!-- Same filter tiles and record cards as the admin Detection Records -->
          <div class="staff-filters-row records-filters staff-records-filters">
            <input type="search" class="staff-search-input" id="staffScansSearch" aria-label="Search scans by farmer name, barangay, or disease" placeholder="Search farmer, barangay or disease" oninput="filterStaffScans()">
            <div class="staff-filter-chips" role="group" aria-label="Filter field scans">
              <button type="button" class="staff-chip active" data-chip="all" aria-pressed="true" onclick="filterStaffScansByDisease('all', this)"><span>All</span> <strong></strong></button>
              <button type="button" class="staff-chip" data-chip="healthy" aria-pressed="false" onclick="filterStaffScansByDisease('healthy', this)"><span>Healthy</span> <strong></strong></button>
              <button type="button" class="staff-chip" data-chip="blast" aria-pressed="false" onclick="filterStaffScansByDisease('blast', this)"><span>Leaf Blast</span> <strong></strong></button>
              <button type="button" class="staff-chip" data-chip="blb" aria-pressed="false" onclick="filterStaffScansByDisease('blb', this)"><span>Bacterial Blight</span> <strong></strong></button>
              <button type="button" class="staff-chip" data-chip="brown_spot" aria-pressed="false" onclick="filterStaffScansByDisease('brown_spot', this)"><span>Brown Spot</span> <strong></strong></button>
              <button type="button" class="staff-chip" data-chip="sheath_blight" aria-pressed="false" onclick="filterStaffScansByDisease('sheath_blight', this)"><span>Sheath Blight</span> <strong></strong></button>
              <button type="button" class="staff-chip" data-chip="tungro" aria-pressed="false" onclick="filterStaffScansByDisease('tungro', this)"><span>Tungro</span> <strong></strong></button>
              <button type="button" class="staff-chip warning" data-chip="urgent" aria-pressed="false" onclick="filterStaffScansByDisease('urgent', this)"><span>Urgent Alerts</span> <strong></strong></button>
            </div>
          </div>

          <div class="admin-table-card staff-table-card">
            <div class="table-responsive">
              <table class="admin-table staff-data-table">
                <thead>
                  <tr>
                    <th style="width: 65px;">Photo</th>
                    <th>Farmer</th>
                    <th>Predicted Disease</th>
                    <th>Confidence / Accuracy</th>
                    <th>Severity Level</th>
                    <th>Date & Time</th>
                    <th style="text-align: right; width: 150px;">Staff Action</th>
                  </tr>
                </thead>
              <tbody id="staffScansTableBody" aria-busy="true">
                  <tr class="app-skeleton-status-row"><td colspan="7"><span class="sr-only" role="status">Loading field surveillance records...</span></td></tr>
                  <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar short"></span></td></tr>
                  <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar short"></span></td></tr>
                  <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar short"></span></td></tr>
                </tbody>
              </table>
            </div>
            <div class="history-pagination-bar admin-users-pagination" id="staffScansPagination" hidden>
              <span class="pagination-info" id="staffScansPaginationInfo" role="status"></span>
              <nav class="pagination-controls" id="staffScansPaginationControls" aria-label="Field scans pagination"></nav>
            </div>
          </div>
        </div>

        <!-- TAB 2: BARANGAY OUTBREAK SURVEILLANCE -->
        <div id="staffOutbreakView" style="display: none;">
          <div class="outbreak-intro-box">
            <div class="outbreak-intro-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="22" height="22"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></div>
            <div>
              <h4>Barangay Outbreak Early-Warning System</h4>
              <p>Real-time cluster tracking of rice leaf bacterial blight, blast, brown spot, and tungro reports submitted by local farmers across Oriental Mindoro.</p>
            </div>
          </div>

          <div class="barangay-cards-grid" id="staffBarangayCardsContainer" aria-busy="true">
            <span class="sr-only" role="status">Loading barangay surveillance data...</span>
            <div class="app-skeleton-barangay" aria-hidden="true"><div class="app-skeleton-barangay-head"><span><i class="app-skeleton-bar medium"></i><i class="app-skeleton-bar short"></i></span><i class="app-skeleton-bar app-skeleton-chip"></i></div><div class="app-skeleton-barangay-pills"><i></i><i></i><i></i><i></i></div><i class="app-skeleton-bar wide"></i></div>
            <div class="app-skeleton-barangay" aria-hidden="true"><div class="app-skeleton-barangay-head"><span><i class="app-skeleton-bar medium"></i><i class="app-skeleton-bar short"></i></span><i class="app-skeleton-bar app-skeleton-chip"></i></div><div class="app-skeleton-barangay-pills"><i></i><i></i><i></i><i></i></div><i class="app-skeleton-bar wide"></i></div>
          </div>
        </div>

        <!-- TAB 3: AGRONOMIST ACTION PROTOCOLS -->
        <div id="staffProtocolsView" style="display: none;">
          <div class="protocol-grid">
            <div class="protocol-card">
              <div class="protocol-header blb">
                <h4>Bacterial Leaf Blight (Xanthomonas oryzae)</h4>
                <span class="protocol-tag">Bacterial Pathogen</span>
              </div>
              <div class="protocol-body">
                <p><strong>Immediate Intervention:</strong> At early water-soaked streak appearance (≤25%), advise copper hydroxide/oxychloride (2.0 g/L). Drain paddy water for 2–3 days.</p>
                <p><strong>Severe Epidemic Protocol:</strong> For kresek/systemic wilt (>60%), apply emergency Streptomycin Sulfate + Oxytetracycline (150–200 ppm). Halt all topdress urea applications immediately.</p>
              </div>
            </div>

            <div class="protocol-card">
              <div class="protocol-header blast">
                <h4>Rice Leaf Blast (Magnaporthe oryzae)</h4>
                <span class="protocol-tag">Fungal Pathogen</span>
              </div>
              <div class="protocol-body">
                <p><strong>Immediate Intervention:</strong> Tricyclazole 75% WP (Beam / Blast-Off) at 0.6–1.0 g/L or Kasugamycin (Kasumin) 1.5–2.0 ml/L.</p>
                <p><strong>Field Management:</strong> Maintain 3–5 cm continuous water depth; do not let the field dry out. Avoid excess nitrogen fertilizer.</p>
              </div>
            </div>

            <div class="protocol-card">
              <div class="protocol-header tungro">
                <h4>Rice Tungro Disease (RTBV & RTSV)</h4>
                <span class="protocol-tag">Viral Vector-Borne</span>
              </div>
              <div class="protocol-body">
                <p><strong>Vector Control (Green Leafhopper - GLH):</strong> Tungro has no direct chemical cure. Target GLH vectors with Dinotefuran / Pymetrozine (1.0–1.5 g/L).</p>
                <p><strong>Rogueing:</strong> Immediately uproot and bag infected yellow-orange clumps to stop virus transmission across the field.</p>
              </div>
            </div>

            <div class="protocol-card">
              <div class="protocol-header brown_spot">
                <h4>Brown Spot (Bipolaris oryzae)</h4>
                <span class="protocol-tag">Nutritional/Fungal</span>
              </div>
              <div class="protocol-body">
                <p><strong>Nutrient Correction:</strong> Brown spot heavily correlates with soil potassium (K) and silica deficiency. Apply Muriate of Potash (30–40 kg/ha).</p>
                <p><strong>Foliar Spray:</strong> Consult a local agriculturist before using Difenoconazole + Azoxystrobin (Amistar Top).</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 10C: ADMIN DASHBOARD (DISEASE BOARD) ═══════════ -->
      <section class="screen{{ $initialScreenId === 'admin-dashboard' ? ' active' : '' }}" id="admin-dashboard">
        <div class="board-head">
          <div class="board-head-title">
            <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><g class="head-sun"><path stroke="#f2b632" stroke-width="3" d="M24 3v4M9 9l3 3M39 9l-3 3M4 23h4M40 23h4"/><circle cx="24" cy="23" r="10" fill="#f2b632"/></g><g class="head-moon"><path fill="#ecd07c" d="M33 26A13 13 0 1 1 22 6a10 10 0 0 0 11 20z"/><path fill="#f2b632" d="M37 6l1.300 3.200L41.500 10.500l-3.200 1.300L37 15l-1.300-3.200-3.200-1.300 3.200-1.300z"/></g><path fill="#56a03a" d="M4 35c7-5 13-5 20-1s13 4 20-1v10H4z"/><path d="M12 43c0-4-1-6-3-8M24 43c0-4 0-6 0-9M36 43c0-4 1-6 3-8"/></svg></span>
            <div class="head-text">
              <h1 id="adminBoardTitle">Welcome</h1>
              <p id="adminBoardSummary"></p>
            </div>
            <span class="board-date"></span>
          </div>
          <div class="board-stats">
            <div class="board-stat"><strong id="adminDashTotalScans">0</strong><span>Total scans</span><small><span id="adminDashTodayScans">0</span> today</small></div>
            <div class="board-stat alert"><strong id="adminDashDetectedDiseases">0</strong><span>Not healthy</span><small id="adminDashOutbreakPercent"></small></div>
            <div class="board-stat"><strong id="adminDashHealthyLeaves">0</strong><span>Healthy</span><small id="adminDashHealthyRatio"></small></div>
            <div class="board-stat"><strong id="adminDashTotalUsers">0</strong><span>Users</span><small id="adminDashUserBreakdown"></small></div>
          </div>
        </div>
        <p class="dashboard-status" id="adminOverviewStatus" role="status" hidden></p>
        <div class="board-dash">
          <section class="board-spot" id="adminBoardSpot" aria-label="Selected scan" aria-live="polite" aria-busy="true"></section>
          <div class="board-lanes" id="adminBoardLanes" aria-busy="true"><span class="sr-only" role="status">Loading your dashboard...</span></div>
          <section class="board-recent" id="adminBoardRecent" aria-label="Recent scans"></section>
        </div>
      </section>

      <!-- ═══════════ SCREEN 11: USER MANAGEMENT ═══════════ -->
      <section class="screen" id="admin-users">
        <div class="admin-header-row">
          <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><path fill="#9ccc4f" d="M25 43c0-8 4-12 9-12s10 4 10 12z"/><circle cx="34" cy="23" r="6" fill="#d99a66"/><path fill="#f2b632" d="M23.500 21L34 11l10.500 10c-6 2-15 2-21 0z"/><path fill="#56a03a" d="M4 44c0-9 5-14 12-14s12 5 12 14z"/><circle cx="16" cy="21" r="7.500" fill="#d99a66"/><path fill="#ecd07c" d="M2.500 18L16 5l13.500 13c-8 3-19 3-27 0z"/></svg></span>
          <div class="admin-title">
            <h2>User Management</h2>
            <p>Manage registered Farmers, Agricultural Extension Staff, and Administrator accounts</p>
          </div>
          <button class="admin-add-btn" onclick="openModal('modalAdminAddUser')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            <span>Add New User</span>
          </button>
        </div>

        <!-- Account totals: each role tile also filters the list below -->
        <div class="user-tiles" role="group" aria-label="Filter accounts by role">
          <button type="button" class="user-tile active" id="adminTabAllUsersBtn" aria-pressed="true" onclick="switchAdminUsersTab('all')">
            <span class="user-tile-count" id="adminTabAllUsersCount">0</span>
            <span class="user-tile-label">All accounts</span>
          </button>
          <button type="button" class="user-tile" id="adminTabFarmersBtn" aria-pressed="false" onclick="switchAdminUsersTab('farmer')">
            <span class="user-tile-count" id="adminTabFarmersCount">0</span>
            <span class="user-tile-label">Farmers</span>
          </button>
          <button type="button" class="user-tile" id="adminTabStaffBtn" aria-pressed="false" onclick="switchAdminUsersTab('agri_worker')">
            <span class="user-tile-count" id="adminTabStaffCount">0</span>
            <span class="user-tile-label">Extension staff</span>
          </button>
          <div class="user-tile user-tile-info">
            <span class="user-tile-count" id="adminStatScans">0</span>
            <span class="user-tile-label">Field scans</span>
          </div>
        </div>

        <div class="admin-controls-row">
          <input type="text" class="admin-search-input" id="adminSearchInput" placeholder="Search account by name, email, or location..." oninput="filterAdminUsersList(true)">
        </div>

        <!-- All Users Table Card -->
        <div class="admin-table-card">
          <div class="table-responsive">
            <table class="admin-table">
              <thead>
                <tr>
                  <th style="width: 55px;">Avatar</th>
                  <th>User Details</th>
                  <th>Role</th>
                  <th>Location</th>
                  <th>Detections</th>
                  <th>Registered</th>
                  <th style="text-align: right; width: 140px;">Actions</th>
                </tr>
              </thead>
              <tbody id="adminUsersTableBody" aria-busy="true">
                <tr class="app-skeleton-status-row"><td colspan="7"><span class="sr-only" role="status">Loading user accounts...</span></td></tr>
                <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar medium"></span></td></tr>
                <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar medium"></span></td></tr>
              </tbody>
            </table>
          </div>
          <div class="history-pagination-bar admin-users-pagination" id="adminUsersPagination" hidden>
            <span class="pagination-info" id="adminUsersPaginationInfo"></span>
            <nav class="pagination-controls" id="adminUsersPaginationControls" aria-label="User list pagination"></nav>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 11B: DISEASE MANAGEMENT ═══════════ -->
      <section class="screen" id="admin-diseases">
        <div class="admin-header-row">
          <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><g><path fill="#56a03a" d="M8 40C8 20 20 8 41 7c0 21-12 33-33 33z"/><path d="M8 40L31 17"/></g><g fill="#f2b632" stroke="#8a3b12"><ellipse cx="20" cy="20" rx="3.200" ry="4.600" transform="rotate(45 20 20)"/><ellipse cx="31" cy="26" rx="2.600" ry="3.800" transform="rotate(45 31 26)"/><circle cx="18" cy="35" r="2"/><circle cx="33" cy="12" r="2"/></g></svg></span>
          <div class="admin-title">
            <h2>Disease Management</h2>
            <p>Add, edit, or configure rice disease information, symptoms, causes, prevention, and treatment protocols</p>
          </div>
          <button class="admin-add-btn" onclick="openModal('modalAdminAddDisease')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            <span>Add Disease Info</span>
          </button>
        </div>

        <!-- Disease Cards Grid Container -->
        <div class="admin-diseases-grid" id="adminDiseasesGrid" aria-busy="true">
          <span class="sr-only" role="status">Loading disease records...</span>
          <div class="admin-disease-skeleton" aria-hidden="true">
            <div class="admin-disease-skeleton-image"></div>
            <div class="admin-disease-skeleton-body">
              <div class="admin-disease-skeleton-line title"></div><div class="admin-disease-skeleton-line short"></div>
              <div class="admin-disease-skeleton-line"></div><div class="admin-disease-skeleton-line medium"></div>
              <div class="admin-disease-skeleton-treatment"></div><div class="admin-disease-skeleton-actions"><i></i><i></i></div>
            </div>
          </div>
          <div class="admin-disease-skeleton" aria-hidden="true">
            <div class="admin-disease-skeleton-image"></div>
            <div class="admin-disease-skeleton-body">
              <div class="admin-disease-skeleton-line title"></div><div class="admin-disease-skeleton-line short"></div>
              <div class="admin-disease-skeleton-line"></div><div class="admin-disease-skeleton-line medium"></div>
              <div class="admin-disease-skeleton-treatment"></div><div class="admin-disease-skeleton-actions"><i></i><i></i></div>
            </div>
          </div>
          <div class="admin-disease-skeleton" aria-hidden="true">
            <div class="admin-disease-skeleton-image"></div>
            <div class="admin-disease-skeleton-body">
              <div class="admin-disease-skeleton-line title"></div><div class="admin-disease-skeleton-line short"></div>
              <div class="admin-disease-skeleton-line"></div><div class="admin-disease-skeleton-line medium"></div>
              <div class="admin-disease-skeleton-treatment"></div><div class="admin-disease-skeleton-actions"><i></i><i></i></div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 11C: DETECTION RECORDS / DETECTION LOGS ═══════════ -->
      <section class="screen" id="admin-scans-logs">
        <div class="admin-header-row">
          <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="8" width="30" height="36" rx="4" fill="#f2b632"/><rect x="11" y="13" width="22" height="27" rx="2" fill="#fff"/><rect x="15" y="4" width="14" height="9" rx="3" fill="#14532d"/><path stroke="#14532d" stroke-width="2.400" d="M15 20h13M15 26h8"/><path fill="#56a03a" d="M24 43c0-11 7-17 20-17 0 11-7 17-20 17z"/><path d="M24 43l12-10"/></svg></span>
          <div class="admin-title">
            <h2>Detection Records & Logs</h2>
            <p>Full centralized repository of all leaf scans submitted by farmers and extension workers</p>
          </div>
        </div>

        <!-- Search & Filter Controls -->
        <div class="staff-filters-row records-filters">
          <input type="search" class="staff-search-input" id="adminScansSearch" aria-label="Search records" placeholder="Search user, place or disease" oninput="filterAdminScansLogs()">
          <div class="staff-filter-chips" role="group" aria-label="Filter records">
            <button type="button" class="staff-chip active" data-chip="all" aria-pressed="true" onclick="filterAdminScansByChip('all', this)"><span>All</span> <strong></strong></button>
            <button type="button" class="staff-chip" data-chip="healthy" aria-pressed="false" onclick="filterAdminScansByChip('healthy', this)"><span>Healthy</span> <strong></strong></button>
            <button type="button" class="staff-chip" data-chip="blast" aria-pressed="false" onclick="filterAdminScansByChip('blast', this)"><span>Leaf Blast</span> <strong></strong></button>
            <button type="button" class="staff-chip" data-chip="blb" aria-pressed="false" onclick="filterAdminScansByChip('blb', this)"><span>Bacterial Blight</span> <strong></strong></button>
            <button type="button" class="staff-chip" data-chip="brown_spot" aria-pressed="false" onclick="filterAdminScansByChip('brown_spot', this)"><span>Brown Spot</span> <strong></strong></button>
            <button type="button" class="staff-chip" data-chip="sheath_blight" aria-pressed="false" onclick="filterAdminScansByChip('sheath_blight', this)"><span>Sheath Blight</span> <strong></strong></button>
            <button type="button" class="staff-chip" data-chip="tungro" aria-pressed="false" onclick="filterAdminScansByChip('tungro', this)"><span>Tungro</span> <strong></strong></button>
          </div>
        </div>

        <!-- Logs Table Card -->
        <div class="admin-table-card">
          <div class="table-responsive">
            <table class="admin-table">
              <thead>
                <tr>
                  <th style="width: 65px;">Photo</th>
                  <th>User</th>
                  <th>Predicted Disease</th>
                  <th>Confidence / Accuracy</th>
                  <th>Severity Level</th>
                  <th>Date & Time</th>
                  <th style="text-align: right; width: 120px;">Action</th>
                </tr>
              </thead>
              <tbody id="adminScansLogsTableBody" aria-busy="true">
                <tr class="app-skeleton-status-row"><td colspan="7"><span class="sr-only" role="status">Loading all detection records...</span></td></tr>
                <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td></tr>
                <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td></tr>
              </tbody>
            </table>
          </div>
          <div class="history-pagination-bar admin-users-pagination" id="adminScansPagination" hidden>
            <span class="pagination-info" id="adminScansPaginationInfo" role="status"></span>
            <nav class="pagination-controls" id="adminScansPaginationControls" aria-label="Detection records pagination"></nav>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 11D: REPORTS & ANALYTICS ═══════════ -->
      <section class="screen" id="admin-reports">
        <div class="admin-header-row">
          <span class="head-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="#1f2710" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="28" width="9" height="15" rx="2" fill="#9ccc4f"/><rect x="19" y="20" width="9" height="23" rx="2" fill="#f2b632"/><rect x="32" y="11" width="9" height="32" rx="2" fill="#56a03a"/><path stroke-width="2.600" d="M3 44h42"/><path stroke="#14532d" stroke-width="2.600" d="M5 19L17 9l7 4L35 4"/></svg></span>
          <div class="admin-title">
            <h2>Reports & Analytics</h2>
            <p>Statistical summaries, disease frequency, timeline trends, and exportable agronomic reports</p>
          </div>
          <div class="reports-actions">
            <button type="button" class="reports-action primary" onclick="exportAdminScansCsv()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              <span>Export CSV</span>
            </button>
            <button type="button" class="reports-action" onclick="window.print()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
              <span>Print</span>
            </button>
          </div>
        </div>

        <!-- Report period: one segmented control -->
        <div class="reports-period" role="group" aria-label="Report period">
          <button type="button" class="reports-period-btn active" id="adminReportDailyBtn" aria-pressed="true" onclick="switchAdminReportPeriod('daily')">
            <strong>Daily</strong><span>Last 7 days</span>
          </button>
          <button type="button" class="reports-period-btn" id="adminReportWeeklyBtn" aria-pressed="false" onclick="switchAdminReportPeriod('weekly')">
            <strong>Weekly</strong><span>Last 6 weeks</span>
          </button>
          <button type="button" class="reports-period-btn" id="adminReportMonthlyBtn" aria-pressed="false" onclick="switchAdminReportPeriod('monthly')">
            <strong>Monthly</strong><span>Last 6 months</span>
          </button>
        </div>

        <!-- 2-Column Analytics Layout -->
        <div class="admin-two-col-grid" style="margin-top: 14px;">
          <!-- Left: Disease Frequency Breakdown -->
          <div class="admin-panel-card">
            <div class="panel-card-header">
              <div class="panel-title-group">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                <h3>Disease Frequency Breakdown</h3>
              </div>
              <span class="badge-pill" style="background: var(--neutral-100); color: var(--neutral-700);">System-Wide</span>
            </div>
            <div class="panel-card-body">
              <div class="disease-meter-list" id="adminReportsDiseaseList" aria-busy="true">
                <span class="sr-only" role="status">Loading disease metrics...</span>
                <div class="app-skeleton-meter" aria-hidden="true"><div><i class="app-skeleton-bar medium"></i><i class="app-skeleton-bar short"></i></div><i class="app-skeleton-meter-track"><i></i></i></div>
                <div class="app-skeleton-meter" aria-hidden="true"><div><i class="app-skeleton-bar wide"></i><i class="app-skeleton-bar short"></i></div><i class="app-skeleton-meter-track"><i></i></i></div>
                <div class="app-skeleton-meter" aria-hidden="true"><div><i class="app-skeleton-bar medium"></i><i class="app-skeleton-bar short"></i></div><i class="app-skeleton-meter-track"><i></i></i></div>
                <div class="app-skeleton-meter" aria-hidden="true"><div><i class="app-skeleton-bar wide"></i><i class="app-skeleton-bar short"></i></div><i class="app-skeleton-meter-track"><i></i></i></div>
              </div>
            </div>
          </div>

          <!-- Right: Detection Timeline Trends Chart -->
          <div class="admin-panel-card">
            <div class="panel-card-header">
              <div class="panel-title-group">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
                <h3 id="adminReportChartTitle">Detection Trends</h3>
              </div>
              <span class="badge-pill" style="background: var(--blue-100); color: var(--blue-700);">Timeline</span>
            </div>
            <div class="panel-card-body" style="padding: 20px;">
              <div class="admin-chart-container" id="adminReportTrendChart" aria-busy="true">
                <span class="sr-only" role="status">Loading trends...</span><div class="app-skeleton-chart" aria-hidden="true"><i style="height:38%;"></i><i style="height:67%;"></i><i style="height:50%;"></i><i style="height:82%;"></i><i style="height:58%;"></i><i style="height:74%;"></i></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ═══════════ SCREEN 12: ACCOUNT & APP SETTINGS (PROFILE & SECURITY) ═══════════ -->
      <section class="screen" id="profile">
        <div class="profile-card">
          <div class="profile-avatar-wrap">
            <div class="profile-avatar" id="profileAvatar">MJ</div>
            <button type="button" class="profile-avatar-edit-overlay" onclick="openModal('modalEditProfile')" title="Change Photo">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            </button>
          </div>
          <h2 id="profileName">Mang Juan</h2>
          <p id="profileSubtitle">Rice Farmer · Roxas, Oriental Mindoro</p>
        </div>

        <div class="profile-menu">
          <h3 class="pm-group-title" data-en="Account" data-tl="Account">Account</h3>
          <div class="pm-group">
            <button type="button" class="pm-row" onclick="openModal('modalEditProfile')">
              <span class="pm-icon green-bg" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></span>
              <span class="pm-label"><strong data-en="Edit profile" data-tl="I-edit ang profile">Edit profile</strong><small data-en="Name, photo, phone and location" data-tl="Pangalan, larawan, telepono at lokasyon">Name, photo, phone and location</small></span>
              <svg class="pm-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
            <button type="button" class="pm-row" id="profileSecurityMenuItem" style="display: none;" onclick="openModal('modalAdminSecuritySettings'); loadAdminSecuritySettings();">
              <span class="pm-icon purple-bg" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></span>
              <span class="pm-label"><strong data-en="Login security" data-tl="Seguridad sa pag-login">Login security</strong><small data-en="Sign-in attempts and lockout policy" data-tl="Bilang ng pagsubok at lockout">Sign-in attempts and lockout policy</small></span>
              <svg class="pm-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>

          <h3 class="pm-group-title" data-en="Help" data-tl="Tulong">Help</h3>
          <div class="pm-group">
            <button type="button" class="pm-row" onclick="openModal('modalDiseaseLibrary')">
              <span class="pm-icon blue-bg" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></span>
              <span class="pm-label"><strong data-en="Rice disease library" data-tl="Aklatan ng sakit ng palay">Rice disease library</strong><small data-en="Symptoms and photos of each disease" data-tl="Sintomas at larawan ng bawat sakit">Symptoms and photos of each disease</small></span>
              <svg class="pm-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
            <button type="button" class="pm-row" onclick="openModal('modalHelpSupport')">
              <span class="pm-icon amber-bg" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></span>
              <span class="pm-label"><strong data-en="Photo and lighting tips" data-tl="Mga tip sa pagkuha ng litrato">Photo and lighting tips</strong><small data-en="Take clearer leaf photos for better scans" data-tl="Mas malinaw na litrato para sa mas tumpak na scan">Take clearer leaf photos for better scans</small></span>
              <svg class="pm-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>

          <button type="button" class="pm-signout" onclick="openModal('modalLogoutConfirm')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            <span data-en="Sign out" data-tl="Mag-sign out">Sign out</span>
          </button>
        </div>
      </section>

    </div><!-- /.web-page-content -->
  </main>

  <!-- ═══════════ MOBILE BOTTOM NAVIGATION ═══════════ -->
  <nav class="mobile-bottom-nav" aria-label="Main">
    <button class="mobile-nav-btn active" data-screen="home" onclick="showScreen('home');">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/></svg>
      <span>Home</span>
    </button>
    <button class="mobile-nav-btn" data-screen="history" onclick="showScreen('history');">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>
      <span>History</span>
    </button>
    <button class="mobile-nav-btn scan-circle-btn" onclick="showScreen('scan')" aria-label="Scan a rice leaf">
      <div class="circle-wrap">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/></svg>
      </div>
      <span class="scan-label" data-en="Scan" data-tl="I-scan">Scan</span>
    </button>
    <button class="mobile-nav-btn" id="mobileDiseaseInfoNav" data-screen="treatment" onclick="showScreen('treatment');" aria-label="Diseases">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 20A7 7 0 0 1 4 13c0-5 4-9 16-9 0 9-3 16-9 16z"/><path d="M4 21c3-5 6-8 11-11"/></svg>
      <span data-en="Diseases" data-tl="Mga Sakit">Diseases</span>
    </button>
    <button class="mobile-nav-btn" data-screen="profile" onclick="showScreen('profile')">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>
      <span>Profile</span>
    </button>
  </nav>

  <button
    type="button"
    class="oryzatix-assistant-shortcut"
    onclick="openOryAssistant();"
    aria-label="Meet Ory and open AI Consultant"
  >
    <span class="oryzatix-assistant-shortcut__intro" id="oryAssistantIntro" data-en="Hi, I'm Ory! Your rice-farming helper is ready." data-tl="Kumusta, ako si Ory! Handa akong tumulong sa pagsasaka ng palay." aria-hidden="true" hidden>Hi, I'm Ory! Your rice-farming helper is ready.</span>
    <span class="oryzatix-assistant-shortcut__leaf oryzatix-assistant-shortcut__leaf--one" aria-hidden="true"></span>
    <span class="oryzatix-assistant-shortcut__leaf oryzatix-assistant-shortcut__leaf--two" aria-hidden="true"></span>
    <span class="oryzatix-assistant-shortcut__sparkle" aria-hidden="true"></span>
    <img class="oryzatix-assistant-shortcut__character" src="{{ asset('images/oryzatix-farm-assistant.png') }}?v={{ $assistantMascotAssetVersion }}" alt="" width="333" height="284" decoding="async">
  </button>
</div><!-- /.web-app-shell -->

{{-- Animated 3D Ory. Loads only where the front-end build exists (Vercel); elsewhere the picture stays. --}}
@if (is_file(public_path('build/manifest.json')))
  @vite('resources/js/ory-mascot.js')
@endif

<!-- ═══════════ MODALS ═══════════ -->

<!-- Detection Result Image Preview -->
<div class="modal-backdrop result-image-preview-backdrop" id="modalResultImagePreview" role="dialog" aria-modal="true" aria-labelledby="resultImagePreviewTitle">
  <div class="result-image-preview-dialog">
    <div class="result-image-preview-header">
      <h3 id="resultImagePreviewTitle">Detection Image</h3>
      <button type="button" class="result-image-preview-close" id="resultImagePreviewClose" onclick="closeModal('modalResultImagePreview')" aria-label="Close image preview">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <img id="resultImagePreview" src="" alt="Detection image preview">
  </div>
</div>

<!-- Admin: Add New User Modal -->
<div class="modal-backdrop" id="modalAdminAddUser">
  <div class="modal-box edit-profile-modal-box">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="modal-header-icon green">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>
        </div>
        <div>
          <h3 style="margin: 0; font-size: 17px; font-weight: 800;">Add New User Account</h3>
          <p style="font-size: 11.5px; color: var(--neutral-500); margin: 2px 0 0;">Create a farmer, staff, or admin account with role permissions</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalAdminAddUser')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <div class="error-banner" id="adminAddUserError"></div>
    <div class="success-banner" id="adminAddUserSuccess"></div>
    <form class="auth-form edit-profile-form" id="adminAddUserForm" onsubmit="handleAdminAddUser(event)">
      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          <span>Full Name</span>
        </label>
        <input type="text" id="adminNewName" class="form-input-styled" placeholder="e.g. Juan Dela Cruz" required>
      </div>
      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
          <span>Email Address</span>
        </label>
        <input type="email" id="adminNewEmail" class="form-input-styled" placeholder="e.g. juan@gmail.com" required>
      </div>
      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          <span>Account Role Category</span>
        </label>
        <select id="adminNewRole" class="form-input-styled" required onchange="syncAdminNewPhoneRequirement()">
          <option value="farmer">Registered Farmer</option>
          <option value="agri_worker">Agricultural Extension Worker / Staff</option>
          <option value="admin">Administrator / Researcher</option>
        </select>
      </div>
      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
          <span>Farm Location / Assigned Office</span>
        </label>
        <input type="text" id="adminNewLocation" class="form-input-styled" placeholder="e.g. Roxas, Oriental Mindoro">
      </div>
      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>
          <span id="adminNewPhoneLabel">Phone Number <small>(optional)</small></span>
        </label>
        <input type="tel" id="adminNewPhone" class="form-input-styled" placeholder="e.g. 0917 123 4567" autocomplete="tel" inputmode="tel" maxlength="30" pattern="[0-9+\(\)\-\s]{7,30}" title="Use 7 or more digits, for example 0917 123 4567" aria-describedby="adminNewPhoneHint">
        <small id="adminNewPhoneHint" style="display: block; margin-top: 4px; font-size: 11.5px; color: var(--neutral-500);" hidden>Farmers see this number on the Extension Staff page.</small>
      </div>
      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <span>Initial Password</span>
        </label>
        <input type="password" id="adminNewPassword" class="form-input-styled" placeholder="Minimum 6 characters" minlength="6" required>
      </div>
      <div style="display: flex; gap: 10px; margin-top: 14px;">
        <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminAddUser')">Cancel</button>
        <button type="submit" class="auth-btn" id="adminAddUserBtn" style="margin-top: 0; flex: 1;">Create Account</button>
      </div>
    </form>
  </div>
</div>

<!-- Admin: Edit User Modal -->
<div class="modal-backdrop" id="modalAdminEditUser">
  <div class="modal-box edit-profile-modal-box">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="modal-header-icon blue">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </div>
        <div>
          <h3 style="margin: 0; font-size: 17px; font-weight: 800;">Edit User Account</h3>
          <p style="font-size: 11.5px; color: var(--neutral-500); margin: 2px 0 0;">Update account credentials, role assignment, and location</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalAdminEditUser')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>

    <div class="error-banner" id="adminEditUserError"></div>
    <div class="success-banner" id="adminEditUserSuccess"></div>

    <form class="auth-form edit-profile-form" id="adminEditUserForm" onsubmit="handleAdminEditUser(event)">
      <input type="hidden" id="adminEditUserId">

      <!-- User Preview Strip -->
      <div class="profile-preview-strip">
        <div class="profile-avatar-small" id="adminEditUserAvatar" style="background: var(--blue-600);">U</div>
        <div style="flex: 1;">
          <div style="font-weight: 800; font-size: 14px; color: var(--neutral-900);" id="adminEditUserPreviewName">User Name</div>
          <div style="font-size: 11.5px; color: var(--neutral-500); margin-top: 1px;" id="adminEditUserPreviewRole">Role · Location</div>
        </div>
      </div>

      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          <span>Full Name</span>
        </label>
        <input type="text" id="adminEditName" class="form-input-styled" required placeholder="e.g. Juan Dela Cruz">
      </div>

      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
          <span>Email Address</span>
        </label>
        <input type="email" id="adminEditEmail" class="form-input-styled" required placeholder="e.g. juan@gmail.com">
      </div>

      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          <span>Account Role</span>
        </label>
        <select id="adminEditRole" class="form-input-styled" required>
          <option value="farmer">Registered Farmer</option>
          <option value="agri_worker">Agricultural Extension Worker</option>
          <option value="admin">Administrator / Researcher</option>
        </select>
      </div>

      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
          <span>Farm Location / Office</span>
        </label>
        <input type="text" id="adminEditLocation" class="form-input-styled" placeholder="e.g. Roxas, Oriental Mindoro">
      </div>
      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>
          <span>Phone Number</span>
        </label>
        <input type="tel" id="adminEditPhone" class="form-input-styled" placeholder="e.g. 0917 123 4567" autocomplete="tel" inputmode="tel" maxlength="30">
      </div>

      <!-- Password Section Divider -->
      <div class="profile-password-divider">
        <div class="divider-line"></div>
        <span class="divider-text">Reset Password (Optional)</span>
        <div class="divider-line"></div>
      </div>

      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <span>New Password</span>
        </label>
        <input type="password" id="adminEditPassword" class="form-input-styled" placeholder="Leave blank to keep unchanged (min 6 chars)" minlength="6">
      </div>

      <div style="display: flex; gap: 10px; margin-top: 14px;">
        <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminEditUser')">Cancel</button>
        <button type="submit" class="auth-btn" id="adminEditUserBtn" style="margin-top: 0; flex: 1;">Update Account</button>
      </div>
    </form>
  </div>
</div>

<!-- Admin: Delete User Confirmation Modal -->
<div class="modal-backdrop" id="modalAdminDeleteUser">
  <div class="modal-box delete-confirm-modal-box">
    <div class="delete-modal-icon">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="3 6 5 6 21 6"/>
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
        <line x1="10" y1="11" x2="10" y2="17"/>
        <line x1="14" y1="11" x2="14" y2="17"/>
      </svg>
    </div>
    <h3 class="delete-modal-title">Delete User Account?</h3>
    <p class="delete-modal-desc">Are you sure you want to delete <strong id="adminDeleteUserName" style="color: var(--neutral-900);">this user</strong>? All associated scan records for this user will also be removed. This action cannot be undone.</p>
    <div class="error-banner" id="adminDeleteUserError" style="margin-bottom: 14px;"></div>
    <div class="delete-modal-actions">
      <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminDeleteUser')">Cancel</button>
      <button type="button" class="btn-modal-danger" id="confirmDeleteUserBtn" onclick="confirmAdminDeleteUser()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
        </svg>
        <span>Yes, Delete Account</span>
      </button>
    </div>
  </div>
</div>

<!-- Admin: Login Security & Attempt Lockout Settings Modal -->
<div class="modal-backdrop" id="modalAdminSecuritySettings">
  <div class="modal-box edit-profile-modal-box" style="max-width: 680px; max-height: 88vh; overflow-y: auto;">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="modal-header-icon green">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
        </div>
        <div>
          <h3 style="margin: 0; font-size: 17px; font-weight: 800;">Login Security & Attempt Policy</h3>
          <p style="font-size: 11.5px; color: var(--neutral-500); margin: 2px 0 0;">Configure password attempt limits and lockout durations</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalAdminSecuritySettings')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>

    <div class="success-banner" id="adminSecuritySuccessBanner"></div>
    <div class="error-banner" id="adminSecurityErrorBanner"></div>

    <!-- Active Security Overview Banner -->
    <div class="admin-panel-card" style="margin: 14px 0 18px;">
      <div class="panel-card-header">
        <div class="panel-title-group">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <h3>Current Active Security Rules</h3>
        </div>
        <span class="badge-pill" style="background: transparent; color: var(--brand-green); font-weight: 800; padding: 0; display: inline-flex; align-items: center; gap: 6px;"><span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--brand-green);"></span>Active &amp; Enforcing</span>
      </div>
      <div class="panel-card-body" style="padding: 16px;">
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px;">
          <div style="background: var(--neutral-50); border: 1px solid var(--neutral-200); border-radius: var(--radius-md); padding: 12px;">
            <div style="font-size: 10.5px; font-weight: 800; color: var(--neutral-500); text-transform: uppercase; letter-spacing: 0.5px;">Max Failed Attempts</div>
            <div style="font-size: 20px; font-weight: 900; color: var(--brand-green); margin-top: 2px;" id="dispActiveMaxAttempts">3 Attempts</div>
            <div style="font-size: 11.5px; color: var(--neutral-600); margin-top: 2px;">Wrong passwords before lockout</div>
          </div>
          <div style="background: var(--neutral-50); border: 1px solid var(--neutral-200); border-radius: var(--radius-md); padding: 12px;">
            <div style="font-size: 10.5px; font-weight: 800; color: var(--neutral-500); text-transform: uppercase; letter-spacing: 0.5px;">Lockout Penalty</div>
            <div style="font-size: 20px; font-weight: 900; color: #e11d48; margin-top: 2px;" id="dispActiveLockoutSeconds">30 Seconds</div>
            <div style="font-size: 11.5px; color: var(--neutral-600); margin-top: 2px;">Cooling-off wait time</div>
          </div>
          <div style="background: var(--neutral-50); border: 1px solid var(--neutral-200); border-radius: var(--radius-md); padding: 12px;">
            <div style="font-size: 10.5px; font-weight: 800; color: var(--neutral-500); text-transform: uppercase; letter-spacing: 0.5px;">Protection Scope</div>
            <div style="font-size: 15px; font-weight: 800; color: var(--neutral-800); margin-top: 4px;">IP &amp; Account Level</div>
            <div style="font-size: 11.5px; color: var(--neutral-600); margin-top: 2px;">Anti brute-force protection</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Security Adjustment Configuration Cards -->
    <div class="admin-security-grid" style="grid-template-columns: 1fr; gap: 16px;">
      <!-- CARD 1: MAX LOGIN ATTEMPTS -->
      <div class="security-setting-card">
        <div>
          <div class="security-card-header">
            <div class="security-card-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
            </div>
            <div class="security-card-title">
              <h3 style="font-size: 15px;">Maximum Failed Login Attempts</h3>
              <p>Allowed consecutive incorrect password attempts before imposing lockout.</p>
            </div>
          </div>

          <div class="security-preset-pills" id="attemptPillsContainer">
            <button type="button" class="sec-preset-pill active" onclick="selectAttemptPreset(3, this)">3 Attempts (Default)</button>
            <button type="button" class="sec-preset-pill" onclick="selectAttemptPreset(5, this)">5 Attempts</button>
            <button type="button" class="sec-preset-pill" onclick="selectAttemptPreset(10, this)">10 Attempts</button>
          </div>

          <div class="form-group" style="margin-top: 14px;">
            <label for="adminMaxAttemptsInput" style="font-size: 11px; font-weight: 800; color: var(--neutral-700);">CUSTOM ATTEMPT LIMIT</label>
            <div class="security-input-row">
              <input type="number" id="adminMaxAttemptsInput" min="1" max="20" value="3" oninput="onCustomAttemptChange()">
              <span>attempts before lockout</span>
            </div>
          </div>
        </div>
        <div style="font-size: 11.5px; color: var(--neutral-500); margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--neutral-100);">
          💡 Recommended: <strong>3 attempts</strong> for optimal protection against unauthorized access.
        </div>
      </div>

      <!-- CARD 2: LOCKOUT PENALTY DURATION -->
      <div class="security-setting-card">
        <div>
          <div class="security-card-header">
            <div class="security-card-icon amber">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            </div>
            <div class="security-card-title">
              <h3 style="font-size: 15px;">Lockout Penalty Duration</h3>
              <p>Base cooling-off duration the user must wait before attempting to sign in again.</p>
            </div>
          </div>

          <div class="security-preset-pills" id="durationPillsContainer">
            <button type="button" class="sec-preset-pill active" onclick="selectDurationPreset(30, this)">30 Seconds (Default)</button>
            <button type="button" class="sec-preset-pill" onclick="selectDurationPreset(60, this)">1 Minute</button>
            <button type="button" class="sec-preset-pill" onclick="selectDurationPreset(120, this)">2 Minutes</button>
            <button type="button" class="sec-preset-pill" onclick="selectDurationPreset(300, this)">5 Minutes</button>
          </div>

          <div class="form-group" style="margin-top: 14px;">
            <label for="adminLockoutDurationInput" style="font-size: 11px; font-weight: 800; color: var(--neutral-700);">CUSTOM LOCKOUT SECONDS</label>
            <div class="security-input-row">
              <input type="number" id="adminLockoutDurationInput" min="5" max="3600" value="30" oninput="onCustomDurationChange()">
              <span>seconds cooling-off period</span>
            </div>
          </div>
        </div>
        <div style="font-size: 11.5px; color: var(--neutral-500); margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--neutral-100);">
          ⏱️ Choose between fast <strong>30 seconds</strong>, <strong>1 minute</strong>, or <strong>2 minutes</strong> base penalty.
        </div>
      </div>
    </div>

    <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px; border-top: 1px solid var(--neutral-200); padding-top: 14px;">
      <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminSecuritySettings')">Cancel</button>
      <button type="button" class="auth-btn" onclick="saveAdminSecuritySettings()" id="btnSaveSecuritySettings" style="margin-top: 0; min-width: 180px;">Save Security Settings</button>
    </div>
  </div>
</div>

<!-- Enhanced Edit Profile Modal -->
<div class="modal-backdrop" id="modalEditProfile">
  <div class="modal-box edit-profile-modal-box">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="modal-header-icon green">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
        </div>
        <div>
          <h3 data-en="Edit Profile Information" data-tl="I-edit ang Profile" style="margin: 0; font-size: 17px; font-weight: 800;">Edit Profile Information</h3>
          <p style="font-size: 11.5px; color: var(--neutral-500); margin: 2px 0 0;">Update your photo, display name, location, and account password</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalEditProfile')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>

    <div class="error-banner" id="editProfileError"></div>
    <div class="success-banner" id="editProfileSuccess"></div>

    <form class="auth-form edit-profile-form" id="editProfileForm" onsubmit="handleUpdateProfile(event)">
      <!-- Interactive Profile Photo & User Preview Strip -->
      <div class="profile-preview-strip">
        <div class="photo-preview-avatar" id="editProfilePhotoPreview" onclick="document.getElementById('editProfilePhotoInput').click()" title="Click to choose profile picture from Gallery or Files">
          <span id="editProfilePhotoInitials">MJ</span>
          <img id="editProfilePhotoImg" src="" alt="" style="display: none;">
          <div class="photo-overlay-badge">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
          </div>
        </div>
        <input type="file" id="editProfilePhotoInput" accept="image/*" style="display: none;" onchange="handleProfilePhotoSelected(event)">

        <div style="flex: 1; min-width: 0;">
          <div style="font-weight: 800; font-size: 13.5px; color: var(--neutral-900); line-height: 1.2;" id="editProfileDisplayName">User</div>
          <div style="font-size: 11px; color: var(--neutral-500); margin: 1px 0 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" id="editProfileDisplayRole">Rice Farmer · Roxas, Oriental Mindoro</div>
          <div class="photo-uploader-actions">
            <button type="button" class="btn-avatar-pick" onclick="document.getElementById('editProfilePhotoInput').click()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="11" height="11"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              <span data-en="Change Photo" data-tl="Palitan ang Larawan">Change Photo</span>
            </button>
            <button type="button" class="btn-avatar-remove" id="btnRemoveProfilePhoto" onclick="handleRemoveProfilePhoto()" style="display: none;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="11" height="11"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              <span data-en="Remove" data-tl="Alisin">Remove</span>
            </button>
          </div>
        </div>
      </div>

      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          <span data-en="Full Name" data-tl="Buong Pangalan">Full Name</span>
        </label>
        <input type="text" id="editName" class="form-input-styled" required placeholder="e.g. Mang Juan Dela Cruz">
      </div>

      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
          <span data-en="Farm Location / Assigned Area" data-tl="Lokasyon ng Sakahan">Farm Location / Assigned Area</span>
        </label>
        <input type="text" id="editLocation" class="form-input-styled" placeholder="e.g. Brgy. San Mariano, Roxas, Oriental Mindoro">
      </div>
      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>
          <span data-en="Phone Number" data-tl="Numero ng Telepono">Phone Number</span>
        </label>
        <input type="tel" id="editPhone" class="form-input-styled" placeholder="e.g. 0917 123 4567" autocomplete="tel" inputmode="tel" maxlength="30">
      </div>

      <!-- Password Section Divider -->
      <div class="profile-password-divider">
        <div class="divider-line"></div>
        <span class="divider-text" data-en="Change Password (Optional)" data-tl="Baguhin ang Password (Opsyonal)">Change Password (Optional)</span>
        <div class="divider-line"></div>
      </div>

      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <span data-en="New Password" data-tl="Bagong Password">New Password</span>
        </label>
        <div class="password-input-wrap">
          <input type="password" id="editPassword" class="form-input-styled" placeholder="Leave blank to keep current password" minlength="6">
          <button type="button" class="btn-toggle-pw" onclick="togglePassword('editPassword', this)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
        </div>
      </div>

      <div class="form-group">
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          <span data-en="Confirm New Password" data-tl="Kumpirmahin ang Password">Confirm New Password</span>
        </label>
        <div class="password-input-wrap">
          <input type="password" id="editPasswordConfirm" class="form-input-styled" placeholder="Re-type new password" minlength="6">
          <button type="button" class="btn-toggle-pw" onclick="togglePassword('editPasswordConfirm', this)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
        </div>
      </div>

      <div class="edit-profile-actions">
        <button type="button" class="btn-secondary-cancel" onclick="closeModal('modalEditProfile')">
          <span data-en="Cancel" data-tl="Kanselahin">Cancel</span>
        </button>
        <button type="submit" class="btn-primary-save" id="saveProfileBtn">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
          <span data-en="Save Profile" data-tl="I-save ang Profile">Save Profile</span>
        </button>
      </div>
    </form>
  </div>
</div>

<!-- Sign-out confirmation: "Midnight field" account sheet -->
<div class="modal-backdrop signout-backdrop" id="modalLogoutConfirm">
  <div class="modal-box signout-card" role="dialog" aria-modal="true" aria-labelledby="signoutTitle" aria-describedby="signoutEmail">
    <div class="signout-avatar-ring"><span class="signout-avatar" id="signoutAvatar">JD</span></div>
    <h3 class="signout-title" id="signoutTitle">Sign out?</h3>
    <p class="signout-email" id="signoutEmail"></p>
    <dl class="signout-session">
      <div><dt data-en="Device" data-tl="Device">Device</dt><dd id="signoutDevice">This browser</dd></div>
      <div><dt data-en="Scans saved" data-tl="Naka-save na scan">Scans saved</dt><dd id="signoutScans">…</dd></div>
    </dl>
    <button type="button" class="signout-confirm" id="confirmLogoutBtn" onclick="confirmLogoutAction()">
      <span data-en="Sign out" data-tl="Mag-sign out">Sign out</span>
    </button>
    <button type="button" class="signout-stay" id="signoutStayBtn" onclick="closeModal('modalLogoutConfirm')">
      <span data-en="Stay signed in" data-tl="Manatiling naka-sign in">Stay signed in</span>
    </button>
  </div>
</div>

<div class="modal-backdrop" id="modalDiseaseLibrary">
  <div class="modal-box">
    <div class="modal-header">
      <h3>Disease Reference Library</h3>
      <button class="modal-close-btn" onclick="closeModal('modalDiseaseLibrary')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <div style="display:flex; flex-direction:column; gap:10px;">
      <div class="treatment-item" style="cursor:pointer;" onclick="closeModal('modalDiseaseLibrary'); selectAndShowTreatment('blast');">
        <h4>Leaf Blast (Magnaporthe oryzae)</h4>
        <p>Spindle-shaped lesions with grayish center and brown margins.</p>
      </div>
      <div class="treatment-item" style="cursor:pointer;" onclick="closeModal('modalDiseaseLibrary'); selectAndShowTreatment('blb');">
        <h4>Bacterial Leaf Blight (Xanthomonas oryzae)</h4>
        <p>Wavy yellow-orange margins drying from leaf tip downwards.</p>
      </div>
      <div class="treatment-item" style="cursor:pointer;" onclick="closeModal('modalDiseaseLibrary'); selectAndShowTreatment('brown_spot');">
        <h4>Brown Spot (Bipolaris oryzae)</h4>
        <p>Small circular brown spots scattered across leaf blade.</p>
      </div>
      <div class="treatment-item" style="cursor:pointer;" onclick="closeModal('modalDiseaseLibrary'); selectAndShowTreatment('sheath_blight');">
        <h4>Sheath Blight (Rhizoctonia solani)</h4>
        <p>Oval or irregular lesions with gray-green centers and brown margins, often starting on lower leaf sheaths near the waterline.</p>
      </div>
      <div class="treatment-item" style="cursor:pointer;" onclick="closeModal('modalDiseaseLibrary'); selectAndShowTreatment('tungro');">
        <h4>Rice Tungro Disease (RTBV / RTSV)</h4>
        <p>Stunted plant growth and yellow-orange discoloration.</p>
      </div>
    </div>
  </div>
</div>

<div class="modal-backdrop" id="modalHelpSupport">
  <div class="modal-box">
    <div class="modal-header">
      <h3>Photography & Lighting Tips</h3>
      <button class="modal-close-btn" onclick="closeModal('modalHelpSupport')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <div style="font-size:13.5px; line-height:1.6; color:#4b5563;">
      <p><strong>Center the Leaf:</strong> Keep the affected blade in the center of the box.</p>
      <p><strong>Bright Daylight:</strong> Scan in natural daylight without harsh shadows.</p>
      <p><strong>Hold Steady:</strong> Ensure sharp focus on lesion spots.</p>
    </div>
  </div>
</div>

<div class="modal-backdrop" id="modalNotifications">
  <div class="modal-box notifications-modal-box" role="dialog" aria-modal="true" aria-labelledby="notificationsModalTitle">
    <div class="modal-header">
      <div>
        <h3 id="notificationsModalTitle">Crop Notifications</h3>
        <p class="notifications-subtitle">Recent rice leaf scans and their health status</p>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalNotifications')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <div class="notifications-toolbar">
      <span id="notificationsUnreadCount" class="notifications-unread-count" aria-busy="true"><span class="sr-only" role="status">Checking for notification updates...</span><span class="app-skeleton-bar app-skeleton-unread" aria-hidden="true"></span></span>
      <div class="notifications-toolbar-actions">
        <button type="button" class="notifications-text-btn" onclick="markNotificationsRead()">Mark all read</button>
        <button type="button" class="notifications-refresh-btn" onclick="loadNotifications(true)" aria-label="Refresh notifications" title="Refresh notifications">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="15" height="15"><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2"/></svg>
        </button>
      </div>
    </div>
    <div id="notificationsList" class="notifications-list" aria-live="polite" aria-busy="true">
      <span class="sr-only" role="status">Loading recent scans...</span>
      <div class="app-skeleton-notification" aria-hidden="true"><span class="app-skeleton-notification-icon"></span><span class="app-skeleton-notification-copy"><i class="app-skeleton-bar medium"></i><i class="app-skeleton-bar short"></i></span><i class="app-skeleton-bar app-skeleton-notification-time"></i></div>
      <div class="app-skeleton-notification" aria-hidden="true"><span class="app-skeleton-notification-icon"></span><span class="app-skeleton-notification-copy"><i class="app-skeleton-bar medium"></i><i class="app-skeleton-bar short"></i></span><i class="app-skeleton-bar app-skeleton-notification-time"></i></div>
      <div class="app-skeleton-notification" aria-hidden="true"><span class="app-skeleton-notification-icon"></span><span class="app-skeleton-notification-copy"><i class="app-skeleton-bar medium"></i><i class="app-skeleton-bar short"></i></span><i class="app-skeleton-bar app-skeleton-notification-time"></i></div>
    </div>
  </div>
</div>

<!-- Staff: Add Advisory Note Modal -->
<div class="modal-backdrop" id="modalStaffAdvisory">
  <div class="modal-box">
    <div class="modal-header">
      <h3>Extension Advisory Note</h3>
      <button class="modal-close-btn" onclick="closeModal('modalStaffAdvisory')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <div class="error-banner" id="staffAdvisoryError"></div>
    <div class="success-banner" id="staffAdvisorySuccess"></div>
    <div class="staff-advisory-scan-preview" id="staffAdvisoryPreview" style="margin-bottom: 14px; padding: 12px; background: var(--neutral-50); border-radius: var(--radius-md); border: 1px solid var(--neutral-200); font-size: 13px;"></div>
    <form class="auth-form" id="staffAdvisoryForm" onsubmit="handleStaffAdvisorySubmit(event)">
      <input type="hidden" id="staffAdvisoryScanId">
      <div class="form-group">
        <label style="font-weight: 700; font-size: 13px; color: var(--neutral-800);">Official Agronomist / Extension Advice</label>
        <textarea id="staffAdvisoryText" rows="4" style="width:100%; padding:10px 12px; border:1.5px solid var(--neutral-300); border-radius:var(--radius-md); font-family:inherit; font-size:13px; resize: vertical;" placeholder="Type your specific field advice, recommended chemical brand, dosage, or cultural action for this farmer..." required></textarea>
      </div>
      <button type="submit" class="auth-btn" id="staffAdvisorySubmitBtn" style="background:var(--brand-green); margin-top: 10px;">Submit Official Advisory</button>
    </form>
  </div>
</div>

<!-- ═══════════ ADMIN DISEASE MANAGEMENT MODALS ═══════════ -->

<!-- Admin: Add Disease Modal -->
<div class="modal-backdrop" id="modalAdminAddDisease">
  <div class="modal-box edit-profile-modal-box" style="max-width: 620px;">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="modal-header-icon green">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
        </div>
        <div>
          <h3 style="margin: 0; font-size: 17px; font-weight: 800;">Add Rice Disease Record</h3>
          <p style="font-size: 11.5px; color: var(--neutral-500); margin: 2px 0 0;">Add new pathogen information, agronomic symptoms, causes, and treatments</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalAdminAddDisease')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <div class="error-banner" id="adminAddDiseaseError"></div>
    <div class="success-banner" id="adminAddDiseaseSuccess"></div>
    <form class="auth-form edit-profile-form" id="adminAddDiseaseForm" onsubmit="handleAdminAddDisease(event)">
      <div class="form-group">
        <label><span>Disease Name</span></label>
        <input type="text" id="adminAddDiseaseName" class="form-input-styled" placeholder="e.g. Bacterial Leaf Blight" required>
      </div>
      <div class="form-group">
        <label><span>Scientific Name / Pathogen</span></label>
        <input type="text" id="adminAddDiseaseSciName" class="form-input-styled" placeholder="e.g. Xanthomonas oryzae pv. oryzae">
      </div>
      <div class="form-group">
        <label><span>Image (Choose File or leave blank for default)</span></label>
        <input type="file" id="adminAddDiseaseImage" accept="image/*" class="form-input-styled">
      </div>
      <div class="form-group">
        <label><span>Description Overview</span></label>
        <textarea id="adminAddDiseaseDesc" rows="3" class="form-input-styled" placeholder="General background of the disease..." required></textarea>
      </div>
      <div class="form-group">
        <label><span>Symptoms</span></label>
        <textarea id="adminAddDiseaseSymptoms" rows="3" class="form-input-styled" placeholder="Visual lesion cues, leaf discoloration..." required></textarea>
      </div>
      <div class="form-group">
        <label><span>Causes & Favorable Factors</span></label>
        <textarea id="adminAddDiseaseCauses" rows="3" class="form-input-styled" placeholder="Weather conditions, excessive nitrogen, vectors..."></textarea>
      </div>
      <div class="form-group">
        <label><span>Prevention Strategies</span></label>
        <textarea id="adminAddDiseasePrevention" rows="3" class="form-input-styled" placeholder="Field sanitation, resistant varieties, spacing..."></textarea>
      </div>
      <div class="form-group">
        <label><span>Recommended Management & Treatment</span></label>
        <textarea id="adminAddDiseaseTreatment" rows="3" class="form-input-styled" placeholder="Chemical bactericides/fungicides, biocontrol, water drainage..." required></textarea>
      </div>
      <div style="display: flex; gap: 10px; margin-top: 14px;">
        <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminAddDisease')">Cancel</button>
        <button type="submit" class="auth-btn" id="adminAddDiseaseBtn" style="margin-top: 0; flex: 1;">Save Disease Info</button>
      </div>
    </form>
  </div>
</div>

<!-- Admin: Edit Disease Modal -->
<div class="modal-backdrop" id="modalAdminEditDisease">
  <div class="modal-box edit-profile-modal-box" style="max-width: 620px;">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="modal-header-icon blue">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </div>
        <div>
          <h3 style="margin: 0; font-size: 17px; font-weight: 800;">Edit Disease Information</h3>
          <p style="font-size: 11.5px; color: var(--neutral-500); margin: 2px 0 0;">Update agronomic recommendations, symptoms, and treatment guidelines</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalAdminEditDisease')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <div class="error-banner" id="adminEditDiseaseError"></div>
    <div class="success-banner" id="adminEditDiseaseSuccess"></div>
    <form class="auth-form edit-profile-form" id="adminEditDiseaseForm" onsubmit="handleAdminEditDisease(event)">
      <input type="hidden" id="adminEditDiseaseId">
      <div class="form-group">
        <label><span>Disease Name</span></label>
        <input type="text" id="adminEditDiseaseName" class="form-input-styled" required>
      </div>
      <div class="form-group">
        <label><span>Scientific Name / Pathogen</span></label>
        <input type="text" id="adminEditDiseaseSciName" class="form-input-styled">
      </div>
      <div class="form-group">
        <label><span>Update Image (Leave blank to keep existing)</span></label>
        <input type="file" id="adminEditDiseaseImage" accept="image/*" class="form-input-styled">
      </div>
      <div class="form-group">
        <label><span>Description Overview</span></label>
        <textarea id="adminEditDiseaseDesc" rows="3" class="form-input-styled" required></textarea>
      </div>
      <div class="form-group">
        <label><span>Symptoms</span></label>
        <textarea id="adminEditDiseaseSymptoms" rows="3" class="form-input-styled" required></textarea>
      </div>
      <div class="form-group">
        <label><span>Causes & Favorable Factors</span></label>
        <textarea id="adminEditDiseaseCauses" rows="3" class="form-input-styled"></textarea>
      </div>
      <div class="form-group">
        <label><span>Prevention Strategies</span></label>
        <textarea id="adminEditDiseasePrevention" rows="3" class="form-input-styled"></textarea>
      </div>
      <div class="form-group">
        <label><span>Recommended Management & Treatment</span></label>
        <textarea id="adminEditDiseaseTreatment" rows="3" class="form-input-styled" required></textarea>
      </div>
      <div style="display: flex; gap: 10px; margin-top: 14px;">
        <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminEditDisease')">Cancel</button>
        <button type="submit" class="auth-btn" id="adminEditDiseaseBtn" style="margin-top: 0; flex: 1;">Update Disease</button>
      </div>
    </form>
  </div>
</div>

<!-- Admin: View Full Disease Details Modal -->
<div class="modal-backdrop" id="modalAdminViewDisease">
  <div class="modal-box edit-profile-modal-box" style="max-width: 680px; max-height: 85vh; overflow-y: auto;">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="modal-header-icon green">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
        </div>
        <div>
          <h3 id="adminViewDiseaseTitle" style="margin: 0; font-size: 17px; font-weight: 800;">Disease Details</h3>
          <p id="adminViewDiseaseSciTitle" style="font-size: 12px; font-style: italic; color: var(--neutral-500); margin: 2px 0 0;">Scientific Name</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalAdminViewDisease')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <div id="adminViewDiseaseContent" style="padding: 10px 0;">
      <!-- Content populated dynamically -->
    </div>
    <div style="display: flex; justify-content: flex-end; align-items: center; gap: 10px; margin-top: 14px; border-top: 1px solid var(--neutral-200); padding-top: 12px;">
      <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminViewDisease')">Close</button>
    </div>
  </div>
</div>

<!-- Admin: Delete Disease Confirmation Modal -->
<div class="modal-backdrop" id="modalAdminDeleteDisease">
  <div class="modal-box delete-confirm-modal-box">
    <div class="delete-modal-icon">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
        <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
      </svg>
    </div>
    <h3 class="delete-modal-title">Delete Disease Entry?</h3>
    <p class="delete-modal-desc">Are you sure you want to delete <strong id="adminDeleteDiseaseName" style="color: var(--neutral-900);">this disease</strong> from the reference library?</p>
    <div class="error-banner" id="adminDeleteDiseaseError" style="margin-bottom: 14px;"></div>
    <div class="delete-modal-actions">
      <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminDeleteDisease')">Cancel</button>
      <button type="button" class="btn-modal-danger" id="confirmDeleteDiseaseBtn" onclick="confirmAdminDeleteDisease()">Yes, Delete Disease</button>
    </div>
  </div>
</div>

<!-- ═══════════ ADMIN DETECTION LOGS & USER SCAN MODALS ═══════════ -->

<!-- Admin: View User Scans History Modal -->
<div class="modal-backdrop" id="modalAdminUserScans">
  <div class="modal-box edit-profile-modal-box" style="max-width: 720px;">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="modal-header-icon green">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        </div>
        <div>
          <h3 style="margin: 0; font-size: 17px; font-weight: 800;" id="adminUserScansModalTitle">User Detection History</h3>
          <p style="font-size: 11.5px; color: var(--neutral-500); margin: 2px 0 0;" id="adminUserScansModalSubtitle">All leaf disease scans performed by this user</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalAdminUserScans')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <div class="table-responsive" style="max-height: 400px; overflow-y: auto; margin-top: 10px;">
      <table class="admin-table">
        <thead>
          <tr>
            <th style="width: 50px;">Photo</th>
            <th>Disease Result</th>
            <th>Confidence</th>
            <th>Leaf Health</th>
            <th>Date & Time</th>
          </tr>
        </thead>
        <tbody id="adminUserScansTableBody" aria-busy="true">
          <tr class="app-skeleton-status-row"><td colspan="5"><span class="sr-only" role="status">Loading user scans...</span></td></tr>
          <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar medium"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar wide"></span></td></tr>
          <tr class="app-skeleton-table-row" aria-hidden="true"><td><span class="app-skeleton-cell-image"></span></td><td><span class="app-skeleton-bar wide"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar short"></span></td><td><span class="app-skeleton-bar medium"></span></td></tr>
        </tbody>
      </table>
    </div>
    <div style="margin-top: 16px; text-align: right;">
      <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminUserScans')">Close</button>
    </div>
  </div>
</div>

<!-- Admin: Scan Zoom / Preview Modal -->
<div class="modal-backdrop" id="modalAdminScanPreview">
  <div class="modal-box edit-profile-modal-box" style="max-width: 540px;">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="modal-header-icon green">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        </div>
        <div>
          <h3 style="margin: 0; font-size: 17px; font-weight: 800;">Detection Record Details</h3>
          <p style="font-size: 11.5px; color: var(--neutral-500); margin: 2px 0 0;" id="adminScanPreviewSub">High-resolution specimen view</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalAdminScanPreview')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>
    <div id="adminScanPreviewContent" style="margin-top: 10px;">
      <!-- Populated dynamically -->
    </div>
    <div style="margin-top: 16px; text-align: right;">
      <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminScanPreview')">Close</button>
    </div>
  </div>
</div>

<!-- Admin: Delete Scan Record Modal -->
<div class="modal-backdrop" id="modalAdminDeleteScan">
  <div class="modal-box delete-confirm-modal-box">
    <div class="delete-modal-icon">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
        <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
      </svg>
    </div>
    <h3 class="delete-modal-title">Delete Detection Record?</h3>
    <p class="delete-modal-desc">Are you sure you want to delete scan record <strong id="adminDeleteScanId" style="color: var(--neutral-900);">#0</strong>? This record will be permanently deleted from system logs.</p>
    <div class="error-banner" id="adminDeleteScanError" style="margin-bottom: 14px;"></div>
    <div class="delete-modal-actions">
      <button type="button" class="btn-modal-cancel" onclick="closeModal('modalAdminDeleteScan')">Cancel</button>
      <button type="button" class="btn-modal-danger" id="confirmDeleteScanBtn" onclick="confirmAdminDeleteScan()">Yes, Delete Record</button>
    </div>
  </div>
</div>

<!-- ═══════════ PWA MOBILE APP & CONNECTIVITY MODALS ═══════════ -->

<!-- Smart PWA Floating Install Banner -->
<div class="pwa-install-banner" id="pwaInstallBanner" style="display: none;">
  <div class="pwa-banner-card">
    <div class="pwa-banner-media">
      <img src="{{ asset('images/logo.png') }}" alt="Oryzatix Logo" class="pwa-banner-icon">
    </div>
    <div class="pwa-banner-body">
      <h4 class="pwa-banner-title">Install ORYZATIX App</h4>
      <p class="pwa-banner-desc">Get fast full-screen leaf disease detection directly from your home screen.</p>
    </div>
    <div class="pwa-banner-actions">
      <button type="button" class="pwa-btn-dismiss" onclick="dismissPwaBanner()">Not Now</button>
      <button type="button" class="pwa-btn-install" onclick="triggerPwaInstall()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        <span>Install</span>
      </button>
    </div>
  </div>
</div>

<!-- Offline Mode Toast Banner -->
<div class="offline-indicator-banner" id="offlineIndicatorBanner" style="display: none;">
  <div class="offline-banner-pill">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="16" height="16"><line x1="1" y1="1" x2="23" y2="23"/><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"/><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"/><path d="M10.71 5.05A16 16 0 0 1 22.58 9"/><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></svg>
    <span>Offline mode: scan with the on-device model and view this device’s records. AI Consultant and other online services need internet.</span>
  </div>
</div>

<!-- Mobile Phone Connect (Wi-Fi LAN QR Code) Modal -->
<div class="modal-backdrop" id="modalMobileConnect">
  <div class="modal-box edit-profile-modal-box mobile-connect-modal">
    <div class="modal-header">
      <div class="mobile-connect-heading">
        <div class="modal-header-icon green">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
        </div>
        <div class="mobile-connect-heading-copy">
          <h3>Open &amp; Install on Mobile Device</h3>
          <p class="mobile-connect-subtitle">Connect your smartphone over local Wi-Fi and install as an App</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalMobileConnect')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>

    <div class="mobile-connect-body">
      <!-- QR Code Display Card -->
      <div class="mobile-qr-card">
        <div class="qr-canvas-wrapper" id="mobileConnectQrCanvasWrap">
          <canvas id="mobileConnectQrCanvas" width="220" height="220"></canvas>
        </div>
        <div class="qr-caption">
          <div class="qr-live-badge"><span class="pulse-dot"></span> Wi-Fi Live Sync</div>
          <p>Scan with your iPhone or Android camera to open instantly</p>
        </div>
      </div>

      <!-- LAN URL Box with Copy Button -->
      <div class="mobile-url-box">
        <label for="mobileLanUrlInput">Direct Mobile Web App URL:</label>
        <div class="url-input-action-row">
          <input type="text" id="mobileLanUrlInput" readonly value="http://192.168.1.34:8000">
          <button type="button" class="btn-copy-url" id="btnCopyMobileUrl" onclick="copyMobileLanUrl()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            <span id="copyUrlLabel">Copy Link</span>
          </button>
        </div>
      </div>

      <!-- Step-by-Step Mobile Setup Guide -->
      <div class="mobile-instructions-grid">
        <div class="step-card">
          <div class="step-num">1</div>
          <div class="step-info">
            <h5>Connect to Wi-Fi</h5>
            <p>Ensure your phone and this computer are connected to the same Wi-Fi network.</p>
          </div>
        </div>

        <div class="step-card">
          <div class="step-num">2</div>
          <div class="step-info">
            <h5>Scan or Open URL</h5>
            <p>Open in <strong>Chrome</strong> (Android) or <strong>Safari</strong> (iPhone).</p>
          </div>
        </div>

        <div class="step-card">
          <div class="step-num">3</div>
          <div class="step-info">
            <h5>Install App</h5>
            <p>Tap <strong>"Install App"</strong> inside Oryzatix to add it to your home screen!</p>
          </div>
        </div>
      </div>
    </div>

    <div class="mobile-connect-actions">
      <a href="{{ asset('downloads/oryzatix.apk') }}" download="oryzatix-release.apk" class="btn-copy-url mobile-download-apk">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        Download Android APK
      </a>
      <button type="button" class="btn-modal-cancel" onclick="closeModal('modalMobileConnect')">Close</button>
      <button type="button" class="auth-btn mobile-install-action" onclick="triggerPwaInstall(); closeModal('modalMobileConnect');">Install on this Device</button>
    </div>
  </div>
</div>

<!-- iOS Safari Add to Home Screen Instructions Modal -->
<div class="modal-backdrop" id="modalIosInstall">
  <div class="modal-box edit-profile-modal-box" style="max-width: 480px;">
    <div class="modal-header">
      <div style="display: flex; align-items: center; gap: 10px;">
        <div class="modal-header-icon green">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>
        </div>
        <div>
          <h3 style="margin: 0; font-size: 17px; font-weight: 800;">Install on iPhone / iPad</h3>
          <p style="font-size: 11.5px; color: var(--neutral-500); margin: 2px 0 0;">Add Oryzatix directly to your home screen</p>
        </div>
      </div>
      <button class="modal-close-btn" onclick="closeModal('modalIosInstall')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
    </div>

    <div class="ios-install-steps" style="padding: 16px 0;">
      <div class="ios-step-item">
        <div class="ios-step-badge">1</div>
        <div class="ios-step-text">
          <p>In Safari, tap the <strong>Share</strong> button <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16" style="vertical-align: middle; color: #0284c7;"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg> at the bottom of the screen.</p>
        </div>
      </div>

      <div class="ios-step-item">
        <div class="ios-step-badge">2</div>
        <div class="ios-step-text">
          <p>Scroll down the share sheet and tap <strong>"Add to Home Screen"</strong> <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16" style="vertical-align: middle;"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>.</p>
        </div>
      </div>

      <div class="ios-step-item">
        <div class="ios-step-badge">3</div>
        <div class="ios-step-text">
          <p>Tap <strong>"Add"</strong> in the top-right corner. Oryzatix will appear on your home screen like a native app!</p>
        </div>
      </div>
    </div>

    <div style="text-align: right; border-top: 1px solid var(--neutral-200); padding-top: 14px;">
      <button type="button" class="auth-btn" onclick="closeModal('modalIosInstall')" style="margin-top: 0; min-width: 120px;">Got it!</button>
    </div>
  </div>
</div>


<script src="{{ asset('js/qrcode.min.js') }}"></script>
<script src="{{ asset('js/admin-board.js') }}?v={{ substr(hash_file('sha256', public_path('js/admin-board.js')) ?: '1', 0, 12) }}"></script>
<script src="{{ asset('js/auth-field-motion.js') }}?v={{ substr(hash_file('sha256', public_path('js/auth-field-motion.js')) ?: '1', 0, 12) }}"></script>
<script src="{{ asset('js/rice-detector.js') }}?v={{ substr(hash_file('sha256', public_path('js/rice-detector.js')) ?: '1', 0, 12) }}"></script>
<script>
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function() {
    let hadServiceWorkerController = Boolean(navigator.serviceWorker.controller);
    let isReloadingForUpdate = false;
    navigator.serviceWorker.addEventListener('controllerchange', function() {
      if (hadServiceWorkerController && !isReloadingForUpdate) {
        isReloadingForUpdate = true;
        window.location.reload();
      }
      hadServiceWorkerController = true;
    });
    navigator.serviceWorker.register('{{ asset('sw.js') }}', { updateViaCache: 'none' }).catch(function() {});
  });
}
</script>
</body>
</html>

