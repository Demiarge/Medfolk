import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';

import { NavBar } from '@/components/NavBar';
import { strings } from '@/strings';
import { icons, type IconName } from '@/theme';

// tabBarIcon is called as a plain function, so keep React Compiler off it.
function tabIcon(active: IconName, inactive: IconName) {
  return function renderTabIcon({
    focused,
    color,
    size,
  }: {
    focused: boolean;
    color: ColorValue;
    size: number;
  }) {
    'use no memo';
    return (
      <MaterialCommunityIcons
        name={focused ? active : inactive}
        color={typeof color === 'string' ? color : undefined}
        size={size}
      />
    );
  };
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <NavBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen
        name="index"
        options={{
          title: strings.tabs.today,
          tabBarIcon: tabIcon(icons.tabToday, icons.tabTodayInactive),
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: strings.tabs.calendar,
          tabBarIcon: tabIcon(icons.tabCalendar, icons.tabCalendarInactive),
        }}
      />
      <Tabs.Screen
        name="medicines"
        options={{
          title: strings.tabs.medicines,
          tabBarIcon: tabIcon(icons.tabMedicines, icons.tabMedicinesInactive),
        }}
      />
      <Tabs.Screen
        name="spending"
        options={{
          title: strings.tabs.spending,
          tabBarIcon: tabIcon(icons.tabSpending, icons.tabSpendingInactive),
        }}
      />
    </Tabs>
  );
}
