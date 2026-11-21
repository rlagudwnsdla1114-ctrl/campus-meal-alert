import {
  Pressable,
  StyleSheet,
  Text,
  View,
  ScrollView,
  type ViewProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ReactNode } from "react";
export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F6F7F3" },
  content: {
    padding: 22,
    maxWidth: 680,
    width: "100%",
    alignSelf: "center",
    gap: 16,
    paddingBottom: 40,
  },
  title: { fontSize: 28, fontWeight: "700", color: "#1E2F27" },
  heading: { fontSize: 19, fontWeight: "700", color: "#236B52" },
  text: { fontSize: 16, lineHeight: 25, color: "#1E2F27" },
  muted: { fontSize: 14, lineHeight: 22, color: "#63736A" },
  card: { padding: 20, borderRadius: 18, backgroundColor: "#fff", gap: 10 },
  row: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap",
    alignItems: "center",
  },
  button: {
    backgroundColor: "#236B52",
    minHeight: 46,
    paddingHorizontal: 17,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  secondary: { backgroundColor: "#E6EFE8" },
  buttonText: { color: "#fff", fontWeight: "600", fontSize: 14 },
  secondaryText: { color: "#236B52" },
  error: { color: "#A13A2A", fontSize: 14, lineHeight: 22 },
  input: {
    borderWidth: 1,
    borderColor: "#B9CBBF",
    borderRadius: 12,
    minHeight: 48,
    padding: 12,
    fontSize: 16,
    backgroundColor: "#fff",
  },
});
export function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.screen} edges={["left", "right", "bottom"]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
export function Card(props: ViewProps) {
  return <View {...props} style={[styles.card, props.style]} />;
}
export function Button({
  label,
  onPress,
  disabled = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        secondary && styles.secondary,
        disabled && { opacity: 0.5 },
      ]}
    >
      <Text style={[styles.buttonText, secondary && styles.secondaryText]}>
        {label}
      </Text>
    </Pressable>
  );
}
