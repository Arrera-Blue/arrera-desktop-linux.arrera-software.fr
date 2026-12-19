%global uuid arrera-desktop@linux.arrera-software.fr

Name:           gnome-shell-extension-arrera-desktop
Version:        2026.5
Release:        1%{?dist}
Summary:        Environnement de bureau unifié pour GNOME Shell (Distribution Arrera Blue)

License:        GPL-2.0-or-later
URL:            https://github.com/Arrera-Blue/arrera-desktop-linux.arrera-software.fr
Source0:        %{name}-%{version}.tar.gz

BuildArch:      noarch

BuildRequires:  glib2-devel
BuildRequires:  gettext
# L'extension modifie des éléments internes de GNOME Shell : seules les versions
# testées sont autorisées. Borne à relever en même temps que metadata.json.
Requires:       gnome-shell >= 50
Requires:       gnome-shell < 51~
Requires:       glib2
Requires:       gpaste
Requires:       gnome-shell-extension-gpaste
Requires:       gnome-shell-extension-desktop-icone
Requires:       gnome-shell-extension-forge
Requires:       gnome-autoar

# Ces extensions gèrent aussi le dock ou la barre
Conflicts:      gnome-shell-extension-dash-to-dock
Conflicts:      gnome-shell-extension-dash-to-panel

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
glib-compile-schemas --strict schemas/
./build_locale.sh

%install
rm -rf %{buildroot}

# Répertoires de destination
install -d -m 0755 %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}
install -d -m 0755 %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/icons
install -d -m 0755 %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/schemas

# Fichiers JavaScript, CSS, métadonnées
install -p -m 0644 metadata.json %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/
install -p -m 0644 stylesheet.css %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/
install -p -m 0644 *.js %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/

# Icônes
install -p -m 0644 icons/* %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/icons/

# Schéma local de l'extension
install -p -m 0644 schemas/org.gnome.shell.extensions.arrera-desktop.gschema.xml %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/schemas/
install -p -m 0644 schemas/gschemas.compiled %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/schemas/

# Schéma système pour GSettings et gnome-control-center
install -d -m 0755 %{buildroot}%{_datadir}/glib-2.0/schemas
install -p -m 0644 schemas/org.gnome.shell.extensions.arrera-desktop.gschema.xml %{buildroot}%{_datadir}/glib-2.0/schemas/

# Traductions
install -d -m 0755 %{buildroot}%{_datadir}/locale
cp -r locale/* %{buildroot}%{_datadir}/locale/
%find_lang arrera-desktop

%files -f arrera-desktop.lang
%license LICENSE
%doc README.md GNOME_SETTINGS_INTEGRATION.md
%{_datadir}/gnome-shell/extensions/%{uuid}/
%{_datadir}/glib-2.0/schemas/org.gnome.shell.extensions.arrera-desktop.gschema.xml

%changelog
* Sat Dec 19 2026 Arrera Software <contact@arrera.org> - 2026.5-1
- Arrera Spot : raccourci Super+Espace ou désactivé, aucune autre touche
- Changement de clavier : raccourcis d'origine sauvegardés, Super+Alt+Espace en remplacement
- GPaste, Forge et Desktop Icone ne sont plus réactivés de force à chaque session
- Réglages Forge et Desktop Icone alignés sur l'état réel des extensions
- AppIndicator toujours actif
- Incompatible avec Dash to Dock et Dash to Panel, désactivées automatiquement
- Secouer la souris : lecture du pointeur allégée, actif dans toutes les saveurs
- Forge désactivé par défaut
- Compatibilité limitée à GNOME 50, seule version testée
- Interface traduisible (gettext), feuille de style générée depuis Sass, licence incluse

* Sat Dec 05 2026 Arrera Software <contact@arrera.org> - 2026.4-1
- Correction de bug

* Wed Dec 02 2026 Arrera Software <contact@arrera.org> - 2026.3-1
- Mise à jour du numéro de version

* Sun Nov 29 2026 Arrera Software <contact@arrera.org> - 2026.2-2
- Thème Material 3 Expressive (clair/sombre auto), synchronisation popovers et correctifs GNOME 50

* Mon Nov 09 2026 Arrera Software <contact@arrera.org> - 1.0.0-0.1.beta1
- Fusion unifiée de dock, top-bar et app-menu dans Arrera Desktop
