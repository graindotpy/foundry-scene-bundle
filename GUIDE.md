---
category: Maps and scenes
audience: GM
---

# Scene Bundle

Saves a whole scene as one file, pictures and all, and adds it to any other world.

## What it's for

A finished map is hours of work: the picture, the walls, the lights, the overhead tiles, the weather, the parallax. Foundry can save a scene's settings, but not the pictures and sounds that it uses, so in another world you'd get a scene full of holes.

This module packs everything into one file. Import that file and you get the scene exactly as it was, in another world on the same server or on somebody else's.

## When to use it

- You build maps ahead of time in a world for building, and move each one to your campaign when it's ready.
- You want to use a map again in a new campaign.
- You want a copy of a scene in a safe place before you change it a lot.

## Saving a scene

Right-click the scene in the **Scenes** list, or in the bar at the top of the screen, and choose **Export whole scene**. Pick what to bring, click **Save file**, and your browser downloads it.

For several scenes in one file, put them in a folder, right-click the folder and choose **Export whole scenes**. If stairs or portals on your scene lead to another scene, the window offers to bring that one too, so that they keep working.

These always come along:

- every level, picture, tile, wall, door, light, sound, drawing, region and map pin
- the scene's lighting, fog and weather
- what other modules have saved on the scene, such as parallax heights and FXMaster's effects
- macros that the scene's regions use

You choose whether to bring these. All three are on to start with:

| Choice | What comes along |
| --- | --- |
| Tokens and their actors | Monsters and other tokens on the map, with their sheets |
| Journal entries | The whole journal entry behind each map pin, and the scene's own notes |
| Playlist | The playlist that belongs to the scene, with its music |

Tokens of players' characters always stay behind. What players have explored of the map doesn't come along either.

When something couldn't be packed, the window tells you: a picture that was gone already, one that comes from a website, or stairs to a scene that you left out.

## Adding a scene to a world

Open the other world, go to the **Scenes** list and click **Import whole scene** at the top. Pick the file and you see what is in it, and whether this world lacks a module that the scene needs. Then click **Add to this world**.

- **Nothing you have is changed.** If the scene is in this world already, you get a second copy beside it. A journal entry, actor or playlist that is here already is used as it is, and not doubled.
- **Players don't see the new scene** until you change its ownership or activate it.
- **The pictures are copied into the world's own folder**, so the scene keeps working when you delete the world that it came from. Deleting the scene leaves its pictures there.
- Journal entries, actors and the rest go in a folder named after the scene.
- If something goes wrong halfway, everything that was added is taken out again.

## Good to know

- **Other modules don't come along, only what they saved.** Parallax heights need the Parallax module in the new world, and an animated fire from an effects library needs that library. The import window names what is missing. Install and turn those on first, then import.
- A scene from Foundry version 13 can go into version 14, but not the other way round.
- Tokens, actors and items only come along between worlds with the same game system.
- A file can come with macros and scripts, and those can change anything in your world. The window says so. Only import files from people you trust.
- Links inside journal entries to things that aren't on the scene won't work in the other world.
- One file can hold up to 4 GB.

## Settings

There are none. Turn the module on in both worlds and it's ready.
