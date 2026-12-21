using System;
using System.Runtime.InteropServices;

namespace Tossy
{
    static class Native
    {
        [DllImport("shell32.dll")]
        static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid rfid, uint flags, IntPtr token, out IntPtr path);

        public static string KnownFolder(Guid id)
        {
            Marshal.ThrowExceptionForHR(SHGetKnownFolderPath(id, 0, IntPtr.Zero, out var p));
            try { return Marshal.PtrToStringUni(p); } finally { Marshal.FreeCoTaskMem(p); }
        }

        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        /// <summary>
        /// Barre de titre aux couleurs de Tossy (Windows 11) : framboise, texte et boutons blancs,
        /// coins arrondis. Sans effet sur Windows 10.
        /// </summary>
        public static void StyleTitleBar(IntPtr hwnd, int r, int g, int b)
        {
            int dark = 1, caption = r | (g << 8) | (b << 16), text = 0xFFFFFF, round = 2;
            DwmSetWindowAttribute(hwnd, 20, ref dark, 4);     // DWMWA_USE_IMMERSIVE_DARK_MODE
            DwmSetWindowAttribute(hwnd, 35, ref caption, 4);  // DWMWA_CAPTION_COLOR
            DwmSetWindowAttribute(hwnd, 34, ref caption, 4);  // DWMWA_BORDER_COLOR
            DwmSetWindowAttribute(hwnd, 36, ref text, 4);     // DWMWA_TEXT_COLOR
            DwmSetWindowAttribute(hwnd, 33, ref round, 4);    // DWMWA_WINDOW_CORNER_PREFERENCE : arrondi
        }

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hwnd);
    }
}
