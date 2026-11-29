package com.kbflow.watch

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent

class MainActivity : ComponentActivity() {
    private lateinit var coach: Coach

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        coach = Coach(this)
        val store = Store(this)
        setContent { App(store, coach) }
    }

    override fun onDestroy() {
        coach.release()
        super.onDestroy()
    }
}
