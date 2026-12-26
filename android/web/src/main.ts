import '@fontsource-variable/readex-pro';
import '@fontsource/gloock';
import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';
import './office-fonts.css';

mount(App, { target: document.getElementById('app')! });
