import React from 'react';
import { Provider, useSelector, useDispatch } from 'react-redux';
import { store } from './src/store/store';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import LoadingScreen from './src/screens/LoadingScreen';
import LoginScreen from './src/screens/LoginScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import { RootState } from './src/store/store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { login } from './src/store/authSlice';
import ProductScreen from './src/screens/ProductScreen';
import OrderLineScreen from './src/screens/OrderLineScreen';
import ValidationScreen from './src/screens/ValidationScreen';

const Stack = createStackNavigator();

const MainNavigator = () => {
  const username = useSelector((state: RootState) => state.auth.username);
  const dispatch = useDispatch();
  const [isLoading, setIsLoading] = React.useState(true);

  React.useEffect(() => {
    const checkLogin = async () => {
      try {
        const savedUsername = await AsyncStorage.getItem('username');
        if (savedUsername) {
          dispatch(login(savedUsername));
        }
      } catch (e) {
        // handle error
      } finally {
        setIsLoading(false);
      }
    };
    checkLogin();
  }, [dispatch]);

  if (isLoading) return <LoadingScreen />;

  return (
    <Stack.Navigator 
      screenOptions={{ 
        headerShown: false,
        gestureEnabled: false // Disable swipe back gesture
      }}
    >
      {username ? (
        <>
          <Stack.Screen 
            name="Dashboard" 
            component={DashboardScreen}
            options={{
              presentation: 'modal'
            }}
          />
          <Stack.Screen 
            name="Product" 
            component={ProductScreen}
            options={{
              presentation: 'card'
            }}
          />
          <Stack.Screen 
            name="OrderLine" 
            component={OrderLineScreen}
            options={{
              presentation: 'card'
            }}
          />
          <Stack.Screen 
            name="Validation" 
            component={ValidationScreen}
            options={{
              presentation: 'modal'
            }}
          />
        </>
      ) : (
        <Stack.Screen name="Login" component={LoginScreen} />
      )}
    </Stack.Navigator>
  );
};

const App = () => (
  <Provider store={store}>
    <NavigationContainer>
      <MainNavigator />
    </NavigationContainer>
  </Provider>
);

export default App;