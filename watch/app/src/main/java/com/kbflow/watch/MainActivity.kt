package com.kbflow.watch

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent

class MainActivity : ComponentActivity() {
    private lateinit var coach: Coach

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Never let the display sleep while this app is open: you look at it mid-rep, hands full.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        coach = Coach(this)
        val store = Store(this)
        setContent { App(store, coach) }
    }

    override fun onDestroy() {
        coach.release()
        super.onDestroy()
    }
}
