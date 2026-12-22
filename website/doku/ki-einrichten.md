---
title: KI-Belegerkennung einrichten
description: Schlüssel des KI-Anbieters in den Einstellungen hinterlegen, Modell wählen, die Belegerkennung einschalten und ein Monatslimit setzen – so richtest du die KI in BillJack ein.
---

# KI einrichten

Die KI-Funktionen sind **optional** und standardmäßig **aus**. Ohne Schlüssel verlässt nichts dein System. Eingerichtet wird je Arbeitsbereich in der Oberfläche – nicht in einer Konfigurationsdatei.

## 1. Schlüssel besorgen

Lege bei deinem KI-Anbieter einen API-Schlüssel an. Die erste Anbindung nutzt die **Claude-API von Anthropic**. Prüfe beim Anbieter, ob ein Vertrag zur Auftragsverarbeitung besteht – Belege enthalten personenbezogene Daten.

## 2. Schlüssel hinterlegen

1. Öffne **Einstellungen › KI**. Nur Inhaberinnen und Inhaber des Arbeitsbereichs sehen diesen Bereich.
2. Füge den Schlüssel ein und speichere. Er wird verschlüsselt gespeichert und **nie wieder angezeigt** – du siehst nur die letzten vier Zeichen.
3. Klicke auf **Verbindung testen**. BillJack macht einen kleinsten Aufruf und meldet Erfolg oder eine bereinigte Fehlermeldung.

## 3. Modell wählen

Wähle das Modell aus der Liste. Voreingestellt ist das leistungsfähigste Modell; kleinere Modelle sind schneller und günstiger, lesen schwierige Belege aber eventuell schlechter.

## 4. Fähigkeiten einschalten

Unter **Funktionen** gibt es heute einen Schalter:

| Funktion            | Wann sie läuft                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| Belege mit KI lesen | nach dem Hochladen eines Belegs: Vorschlag für Gegenseite, Nummer, Datum, Betrag und Kategorie |

Weitere Fähigkeiten (Kategorisieren, Zuordnung unterstützen, Texte entwerfen) sind im Kern vorbereitet, aber noch nicht in der Oberfläche anschließbar.

Beim ersten Einschalten zeigt BillJack, **welche Daten an wen gehen**.

## 5. Limit setzen

Setze ein **monatliches Aufruf-Limit**. Ist es erreicht, ruft BillJack die KI nicht mehr auf und sagt dir das verständlich. Der Zähler steht in den Einstellungen.

## Eigene Basis-Adresse

Für kompatible Gateways oder selbst betriebene Modelle kannst du eine **Basis-Adresse** angeben. Erlaubt ist nur `https`, und Adressen im privaten Netz sind in Produktion gesperrt – damit lässt sich die Einstellung nicht missbrauchen, um interne Dienste anzusprechen.

## Was protokolliert wird

Jeder Aufruf: Fähigkeit, Modell, Bezug, Token-Zahlen, Dauer und Ergebnis-Status. **Nie** der Inhalt des Belegs und nie der Schlüssel.

Mehr zur Funktion: [KI-Belegerkennung](/funktionen/ki-belegerkennung).
