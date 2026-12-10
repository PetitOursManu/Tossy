# Le pont JavaScript est appelé par nom depuis la page web : ne pas renommer ses méthodes.
-keepclassmembers class app.tossy.Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
