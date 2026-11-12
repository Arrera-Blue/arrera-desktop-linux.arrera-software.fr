%global uuid arrera-desktop@linux.arrera-software.fr

Name:           gnome-shell-extension-arrera-desktop
Version:        1.0.0
Release:        0.1.beta1%{?dist}
Summary:        Environnement de bureau unifié pour GNOME Shell (Distribution Arrera Blue)

License:        GPL-2.0-or-later
URL:            https://github.com/Arrera-Blue/arrera-desktop
Source0:        %{name}-%{version}.tar.gz

BuildArch:      noarch

BuildRequires:  glib2-devel
Requires:       gnome-shell >= 45
Requires:       glib2
Requires:       gpaste
Requires:       gnome-shell-extension-gpaste

Provides:       arrera-desktop = %{version}-%{release}
Provides:       gnome-shell-extension-dock = %{version}-%{release}
Provides:       gnome-shell-extension-top-bar = %{version}-%{release}
Provides:       gnome-shell-extension-app-menu = %{version}-%{release}

Obsoletes:      gnome-shell-extension-arrera-dock < %{version}-%{release}
Obsoletes:      gnome-shell-extension-arrera-top-bar < %{version}-%{release}
Obsoletes:      gnome-shell-extension-arrera-app-menu < %{version}-%{release}

%description
Arrera Desktop est une extension unifiée pour GNOME Shell regroupant le dock
moderne, la barre supérieure personnalisable et le lanceur d'applications
flottant de la distribution Arrera Blue Linux.

Fonctionnalités :
- Dock moderne multi-positions (bas, gauche, droite) avec autohide et mode barre
- Remplacement du Dash natif de GNOME et synchronisation fluide avec l'Overview
- Barre supérieure avec thèmes (invisible, teinté), masquage total et indicateurs
- Lanceur d'applications flottant et popover compact au-dessus du dock
- Support natif des 3 presets de bureau Arrera Blue (Moderne, Barre unique, Island)
- Schéma GSettings unifié et intégration GNOME Settings

%prep
%autosetup -n %{name}-%{version}

%build
glib-compile-schemas schemas/

%install
rm -rf %{buildroot}

# Répertoires de destination
install -d -m 0755 %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}
install -d -m 0755 %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/icons
install -d -m 0755 %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/schemas

# Fichiers JavaScript, CSS, métadonnées
install -p -m 0644 metadata.json %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/
install -p -m 0644 extension.js %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/
install -p -m 0644 topBar.js %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/
install -p -m 0644 dock.js %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/
install -p -m 0644 appLauncher.js %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/
install -p -m 0644 stylesheet.css %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/

# Icônes
install -p -m 0644 icons/* %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/icons/

# Schéma local de l'extension
install -p -m 0644 schemas/org.gnome.shell.extensions.arrera-desktop.gschema.xml %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/schemas/
install -p -m 0644 schemas/gschemas.compiled %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/schemas/

# Schéma système pour GSettings et gnome-control-center
install -d -m 0755 %{buildroot}%{_datadir}/glib-2.0/schemas
install -p -m 0644 schemas/org.gnome.shell.extensions.arrera-desktop.gschema.xml %{buildroot}%{_datadir}/glib-2.0/schemas/

%files
%doc README.md GNOME_SETTINGS_INTEGRATION.md
%{_datadir}/gnome-shell/extensions/%{uuid}/
%{_datadir}/glib-2.0/schemas/org.gnome.shell.extensions.arrera-desktop.gschema.xml

%changelog
* Mon Nov 09 2026 Arrera Software <contact@arrera.org> - 1.0.0-0.1.beta1
- Fusion unifiée de dock, top-bar et app-menu dans Arrera Desktop
