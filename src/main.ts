import { mount } from 'svelte';
import '@fontsource-variable/readex-pro/wght.css';
import '@fontsource/gloock/latin-400.css';
import '@fontsource/righteous/latin-400.css';
import './app.css';
import App from './App.svelte';

export default mount(App, { target: document.getElementById('app')! });
