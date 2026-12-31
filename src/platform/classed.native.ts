/**
 * React Native's primitives typed with `className`, which NativeWind (set up
 * by the host app, as for `@sudobility/components-rn`) turns into styles, so
 * colours are the theme's and follow dark mode. React Native's own types do
 * not know the prop.
 */
import type { ComponentRef, ComponentType, Ref } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type PressableProps,
  type ScrollViewProps,
  type TextInputProps,
  type TextProps,
  type ViewProps,
} from 'react-native';

type Classed<P> = ComponentType<P & { className?: string }>;

export const ClassedView = View as unknown as Classed<ViewProps>;
export const ClassedText = Text as unknown as Classed<TextProps>;
export const ClassedPressable = Pressable as unknown as Classed<PressableProps>;
export const ClassedTextInput = TextInput as unknown as Classed<
  TextInputProps & { ref?: Ref<ComponentRef<typeof TextInput>> }
>;
export const ClassedScrollView = ScrollView as unknown as Classed<
  ScrollViewProps & { contentContainerClassName?: string }
>;
