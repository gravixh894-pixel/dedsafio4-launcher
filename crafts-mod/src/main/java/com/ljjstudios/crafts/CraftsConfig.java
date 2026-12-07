package com.ljjstudios.crafts;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.util.Identifier;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Qué crafteos están desactivados. Se guarda en config/ljj-crafts.json.
 *
 * - disabledMods: mods apagados completos (también apaga las recetas nuevas
 *   que el mod agregue en una actualización).
 * - disabledRecipes: recetas apagadas una por una en un mod encendido.
 * - enabledRecipes: recetas encendidas una por una dentro de un mod apagado.
 */
public final class CraftsConfig {
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
    private static final Path FILE = FabricLoader.getInstance().getConfigDir().resolve("ljj-crafts.json");

    private static final Set<String> disabledMods = ConcurrentHashMap.newKeySet();
    private static final Set<String> disabledRecipes = ConcurrentHashMap.newKeySet();
    private static final Set<String> enabledRecipes = ConcurrentHashMap.newKeySet();

    private CraftsConfig() {}

    private static class Data {
        List<String> disabledMods = new ArrayList<>();
        List<String> disabledRecipes = new ArrayList<>();
        List<String> enabledRecipes = new ArrayList<>();
    }

    public static boolean isDisabled(Identifier id) {
        String key = id.toString();
        if (disabledRecipes.contains(key)) return true;
        return disabledMods.contains(id.getNamespace()) && !enabledRecipes.contains(key);
    }

    public static boolean anyDisabled() {
        return !disabledMods.isEmpty() || !disabledRecipes.isEmpty();
    }

    /** Enciende o apaga un mod completo (borra los cambios receta por receta). */
    public static void setMod(String namespace, boolean enabled) {
        if (enabled) disabledMods.remove(namespace);
        else disabledMods.add(namespace);
        String prefix = namespace + ":";
        disabledRecipes.removeIf(s -> s.startsWith(prefix));
        enabledRecipes.removeIf(s -> s.startsWith(prefix));
        save();
    }

    public static void setRecipe(Identifier id, boolean enabled) {
        String key = id.toString();
        if (disabledMods.contains(id.getNamespace())) {
            if (enabled) enabledRecipes.add(key);
            else enabledRecipes.remove(key);
            disabledRecipes.remove(key);
        } else {
            if (enabled) disabledRecipes.remove(key);
            else disabledRecipes.add(key);
            enabledRecipes.remove(key);
        }
        save();
    }

    public static void load() {
        if (!Files.exists(FILE)) return;
        try {
            Data data = GSON.fromJson(Files.readString(FILE), Data.class);
            if (data == null) return;
            if (data.disabledMods != null) disabledMods.addAll(data.disabledMods);
            if (data.disabledRecipes != null) disabledRecipes.addAll(data.disabledRecipes);
            if (data.enabledRecipes != null) enabledRecipes.addAll(data.enabledRecipes);
            LjjCrafts.LOG.info("LJJ Crafts: {} mods y {} recetas desactivadas", disabledMods.size(), disabledRecipes.size());
        } catch (Exception e) {
            LjjCrafts.LOG.error("LJJ Crafts: no se pudo leer {}", FILE, e);
        }
    }

    private static void save() {
        Data data = new Data();
        data.disabledMods = sorted(disabledMods);
        data.disabledRecipes = sorted(disabledRecipes);
        data.enabledRecipes = sorted(enabledRecipes);
        try {
            Files.createDirectories(FILE.getParent());
            Files.writeString(FILE, GSON.toJson(data));
        } catch (IOException e) {
            LjjCrafts.LOG.error("LJJ Crafts: no se pudo guardar {}", FILE, e);
        }
    }

    private static List<String> sorted(Set<String> set) {
        List<String> list = new ArrayList<>(set);
        list.sort(null);
        return list;
    }
}
