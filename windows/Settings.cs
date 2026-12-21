using System;
using System.Globalization;
using System.IO;
using System.Reflection;
using Microsoft.Win32;

namespace Tossy
{
    static class Paths
    {
        /// <summary>Données de l'appli (moteur web, cookies de session) : %LOCALAPPDATA%\Tossy.</summary>
        public static string Data => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Tossy");
        public static string WebData => Path.Combine(Data, "WebView2");
        public static string Exe => Assembly.GetExecutingAssembly().Location;
        public static string Version
        {
            get { var v = Assembly.GetExecutingAssembly().GetName().Version; return v.Major + "." + v.Minor + "." + v.Build; }
        }

        /// <summary>Dossier Téléchargements de l'utilisateur (même s'il a été déplacé).</summary>
        public static string Downloads
        {
            get
            {
                try { return Native.KnownFolder(new Guid("374DE290-123F-4565-9164-39C4925E467B")); }
                catch { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads"); }
            }
        }
    }

    /// <summary>Réglages de l'appli, dans HKCU\Software\Tossy.</summary>
    static class Settings
    {
        const string Key = @"Software\Tossy";

        static object Get(string name) { using (var k = Registry.CurrentUser.OpenSubKey(Key)) return k?.GetValue(name); }
        static void Set(string name, object value)
        {
            using (var k = Registry.CurrentUser.CreateSubKey(Key))
            {
                if (value == null) k.DeleteValue(name, false);
                else k.SetValue(name, value);
            }
        }

        /// <summary>Origine du serveur Tossy (https://tossy.example.com), ou null tant qu'elle n'est pas choisie.</summary>
        public static string Server
        {
            get => Get("Server") as string;
            set => Set("Server", value);
        }

        /// <summary>Dossier où arrivent les fichiers reçus (Téléchargements\Tossy par défaut).</summary>
        public static string Folder
        {
            get
            {
                var f = Get("Folder") as string;
                return string.IsNullOrWhiteSpace(f) ? Path.Combine(Paths.Downloads, "Tossy") : f;
            }
            set => Set("Folder", value);
        }

        /// <summary>Lancer Tossy à l'ouverture de la session Windows (oui par défaut).</summary>
        public static bool Autostart
        {
            get => !(Get("Autostart") is int i) || i != 0;
            set => Set("Autostart", value ? 1 : 0);
        }

        /// <summary>Taille de la fenêtre, en pixels à 100 %.</summary>
        public static int Width { get => Get("Width") is int i ? i : 0; set => Set("Width", value); }
        public static int Height { get => Get("Height") is int i ? i : 0; set => Set("Height", value); }

        public static void DeleteAll() { try { Registry.CurrentUser.DeleteSubKeyTree(Key, false); } catch { } }
    }

    /// <summary>Textes de l'appli : français sur un Windows en français, anglais sinon.</summary>
    static class L
    {
        public static readonly bool Fr = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "fr";
        public static string T(string fr, string en) => Fr ? fr : en;
    }
}
